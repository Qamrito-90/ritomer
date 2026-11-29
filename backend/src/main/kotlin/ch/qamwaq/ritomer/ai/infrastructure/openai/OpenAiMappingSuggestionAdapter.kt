package ch.qamwaq.ritomer.ai.infrastructure.openai

import ch.qamwaq.ritomer.ai.access.AbstentionReason
import ch.qamwaq.ritomer.ai.access.MappingInferenceInput
import ch.qamwaq.ritomer.ai.access.MappingInferenceResult
import ch.qamwaq.ritomer.ai.access.MappingSuggestionInferenceAccess
import com.fasterxml.jackson.core.JsonFactory
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.ObjectMapper
import com.openai.client.okhttp.OpenAIOkHttpClient
import com.openai.core.JsonValue
import com.openai.core.LogLevel
import com.openai.errors.OpenAIException
import com.openai.errors.OpenAIInvalidDataException
import com.openai.models.ResponseFormatJsonSchema
import com.openai.models.chat.completions.ChatCompletion
import com.openai.models.chat.completions.ChatCompletionCreateParams
import io.micrometer.core.instrument.MeterRegistry
import io.micrometer.core.instrument.Timer
import jakarta.annotation.PreDestroy
import java.io.IOException
import java.io.InterruptedIOException
import java.net.Proxy
import java.security.MessageDigest
import java.time.Duration
import java.util.HexFormat
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okio.BufferedSink
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.core.io.ClassPathResource
import org.springframework.stereotype.Component

private const val MODEL = "gpt-5.4-mini-2026-03-17"
private const val PROMPT_SHA = "d6ef6813991873de71d0cda48459cf6f9351deaa9bd72c1f8702b00e54ebeaee"
private const val SCHEMA_SHA = "2cab5e8a34889db7ad5b7a96c4326d38a2c090cf132a6c372367b8136d246cef"
private const val MAX_RESPONSE_BYTES = 16_384L
private class OversizedResponse : IOException()

@Component
@Profile("local", "test")
@ConditionalOnProperty(name = ["ritomer.security.session.enabled", "ritomer.ai.mapping-local-inference.enabled"], havingValue = "true")
class OpenAiMappingSuggestionAdapter(
  @Value("\${ritomer.ai.mapping-local-inference.port:18048}") port: Int,
  private val meters: MeterRegistry
) : MappingSuggestionInferenceAccess {
  private val mapper = ObjectMapper(JsonFactory.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).build())
    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
  private val prompt = pinnedText("mapping-suggestion-system-v1.md", PROMPT_SHA)
  private val format = run {
    val schema = ResponseFormatJsonSchema.JsonSchema.Schema.builder()
    mapper.readTree(pinnedText("mapping-provider-output-v1.schema.json", SCHEMA_SHA)).properties().forEach { (key, node) ->
      schema.putAdditionalProperty(key, JsonValue.from(mapper.convertValue(node, Any::class.java)))
    }
    ResponseFormatJsonSchema.builder().jsonSchema(
      ResponseFormatJsonSchema.JsonSchema.builder().name("mapping_provider_v1").strict(true).schema(schema.build()).build()
    ).build()
  }

  init { require(port in 1..65535) { "A local simulator port is required." } }

  private val transport = OkHttpClient.Builder()
    .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).proxy(Proxy.NO_PROXY)
    .addInterceptor { chain ->
      val request = chain.request()
      val body = requireNotNull(request.body)
      // An HTTP 503 with Retry-After: 0 must not replay a generation POST.
      val once = object : RequestBody() {
        override fun contentType() = body.contentType()
        override fun contentLength() = body.contentLength()
        override fun writeTo(sink: BufferedSink) = body.writeTo(sink)
        override fun isOneShot() = true
      }
      val response = chain.proceed(request.newBuilder().post(once).build())
      try {
        if (response.body?.source()?.request(MAX_RESPONSE_BYTES + 1) == true) throw OversizedResponse()
        response
      } catch (error: IOException) {
        response.close()
        throw error
      }
    }.build()
  private val client = OpenAIOkHttpClient.builder().okHttpClient(transport)
    .baseUrl("http://127.0.0.1:$port/v1").apiKey("local-simulator")
    .maxRetries(0).timeout(Duration.ofSeconds(2)).logLevel(LogLevel.OFF).disableTelemetry(true).build()

  @PreDestroy
  fun close() = client.close()

  override fun infer(input: MappingInferenceInput): MappingInferenceResult {
    val sample = Timer.start(meters)
    val params = ChatCompletionCreateParams.builder().model(MODEL).store(false).maxCompletionTokens(256)
      .addSystemMessage(prompt).addUserMessage(mapper.writeValueAsString(input)).responseFormat(format).build()
    val result = try {
      val reply = client.chat().completions().create(params)
      reply.usage().ifPresent { usage ->
        meters.counter("ritomer.mapping.local.tokens", "direction", "input").increment(usage.promptTokens().toDouble())
        meters.counter("ritomer.mapping.local.tokens", "direction", "output").increment(usage.completionTokens().toDouble())
      }
      val choice = reply.choices().singleOrNull()
      if (reply.model() != MODEL || choice == null || choice.finishReason() != ChatCompletion.Choice.FinishReason.STOP ||
        choice.message().refusal().isPresent) MappingInferenceResult.Invalid
      else decode(choice.message().content().orElse(""), input)
    } catch (_: JsonProcessingException) {
      MappingInferenceResult.Invalid
    } catch (_: OpenAIInvalidDataException) {
      MappingInferenceResult.Invalid
    } catch (error: OpenAIException) {
      val causes = generateSequence<Throwable>(error) { it.cause }.toList()
      when {
        causes.any { it is OversizedResponse || it is JsonProcessingException } -> MappingInferenceResult.Invalid
        causes.any { it is InterruptedIOException } -> MappingInferenceResult.Timeout
        else -> MappingInferenceResult.Unavailable
      }
    }
    sample.stop(meters.timer("ritomer.mapping.local.request", "result", result.javaClass.simpleName,
      "model", MODEL, "schema", SCHEMA_SHA, "prompt", PROMPT_SHA))
    return result
  }

  private fun decode(content: String, input: MappingInferenceInput): MappingInferenceResult {
    val root = mapper.readTree(content) ?: return MappingInferenceResult.Invalid
    if (root.fieldNames().asSequence().toSet() != setOf("result")) return MappingInferenceResult.Invalid
    val row = root.path("result")
    val fields = row.fieldNames().asSequence().toSet()
    val evidence = row.path("evidenceCodes")
    if (!evidence.isArray) return MappingInferenceResult.Invalid
    val codes = evidence.map { it.textValue() }
    return when (row.path("outcome").textValue()) {
      "SUGGESTION" -> {
        val target = row.path("targetCode").textValue()
        if (fields == setOf("outcome", "targetCode", "evidenceCodes") &&
          codes.sortedBy { it ?: "" } == listOf("ACCOUNT_LABEL", "TARGET_TAXONOMY") &&
          target != null && input.candidates.any { it.code == target }) MappingInferenceResult.Suggestion(target)
        else MappingInferenceResult.Invalid
      }
      "ABSTENTION" -> {
        val reason = AbstentionReason.entries.find { it.name == row.path("abstentionReasonCode").textValue() }
        if (fields == setOf("outcome", "abstentionReasonCode", "evidenceCodes") && codes == listOf("ACCOUNT_LABEL") && reason != null)
          MappingInferenceResult.Abstention(reason)
        else MappingInferenceResult.Invalid
      }
      else -> MappingInferenceResult.Invalid
    }
  }

  private fun pinnedText(name: String, sha: String): String {
    val text = ClassPathResource("ai/$name").inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }.replace("\r\n", "\n")
    require(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))) == sha) {
      "Pinned local inference resource changed: $name"
    }
    return text
  }
}
