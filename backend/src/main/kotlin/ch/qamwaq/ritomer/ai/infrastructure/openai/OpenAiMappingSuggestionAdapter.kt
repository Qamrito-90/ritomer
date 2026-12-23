package ch.qamwaq.ritomer.ai.infrastructure.openai

import ch.qamwaq.ritomer.ai.access.AbstentionReason
import ch.qamwaq.ritomer.ai.access.MappingInferenceAttempt
import ch.qamwaq.ritomer.ai.access.MappingInferenceInput
import ch.qamwaq.ritomer.ai.access.MappingInferenceResult
import ch.qamwaq.ritomer.ai.access.MappingInferenceSource
import ch.qamwaq.ritomer.ai.access.MappingSuggestionInferenceAccess
import ch.qamwaq.ritomer.ai.access.MissionSimulationAccess
import ch.qamwaq.ritomer.ai.access.SimulationEvidence
import ch.qamwaq.ritomer.ai.access.SimulationGrant
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.JsonNode
import com.openai.client.okhttp.OpenAIOkHttpClient
import com.openai.core.JsonValue
import com.openai.core.LogLevel
import com.openai.errors.OpenAIException
import com.openai.errors.OpenAIInvalidDataException
import com.openai.models.ResponseFormatJsonSchema
import com.openai.models.chat.completions.ChatCompletionCreateParams
import io.micrometer.core.instrument.MeterRegistry
import java.io.IOException
import java.io.InterruptedIOException
import java.math.BigInteger
import java.net.Proxy
import java.nio.file.Path
import java.time.Duration
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okio.Buffer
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
private const val MAX_OUTPUT_TOKENS = 256L

@Component
@Profile("local", "test")
@ConditionalOnProperty(name = ["ritomer.security.session.enabled", "ritomer.ai.mapping-local-inference.enabled"], havingValue = "true")
class OpenAiMappingSuggestionAdapter(
  @Value("\${ritomer.ai.mapping-local-inference.port:18048}") port: Int,
  private val meters: MeterRegistry,
  @Value("\${ritomer.ai.mapping-local-inference.state-directory:}") stateDirectory: String,
  @Value("\${ritomer.ai.mapping-local-inference.real-enabled:false}") realEnabled: Boolean,
  @Value("\${ritomer.ai.mapping-local-inference.real-destination:OPENAI_EU}") realDestination: MappingInferenceSource = MappingInferenceSource.OPENAI_EU
) : MappingSuggestionInferenceAccess, MissionSimulationAccess {
  private val source = if (realEnabled) realDestination else MappingInferenceSource.SIMULATOR
  private val trial = OpenAiMappingTrial(Path.of(stateDirectory), source)
  private val endpoint = when (source) {
    MappingInferenceSource.OPENAI_GLOBAL -> "https://api.openai.com/v1"
    MappingInferenceSource.OPENAI_EU -> "https://eu.api.openai.com/v1"
    MappingInferenceSource.SIMULATOR -> "http://127.0.0.1:$port/v1"
  }
  private val mapper = trialJson
  init {
    require(realDestination != MappingInferenceSource.SIMULATOR) { "Select an OpenAI destination for real inference." }
    require(port in 1..65535) { "A local simulator port is required." }
  }

  private class Refused : IOException()
  private class BadResponse : IOException()
  private class UpstreamUnavailable : IOException()

  private data class ReportedUsage(val input: BigInteger, val output: BigInteger) {
    val total: BigInteger get() = input + output

    fun estimatedCost(grant: OpenAiMappingTrial.Grant) =
      input.toBigDecimal() * grant.cost(1, 0) + output.toBigDecimal() * grant.cost(0, 1)
  }

  private fun readUsage(node: JsonNode): ReportedUsage? {
    fun count(name: String): BigInteger? = node.path(name).takeIf { it.isIntegralNumber }
      ?.bigIntegerValue()?.takeIf { it.signum() >= 0 }
    val input = count("prompt_tokens") ?: return null
    val output = count("completion_tokens") ?: return null
    return ReportedUsage(input, output).takeIf { it.total == count("total_tokens") }
  }

  override fun currentGrant(): SimulationGrant? {
    if (source != MappingInferenceSource.SIMULATOR) return null
    val grant = trial.readGrant()?.takeIf { it.missionOnly } ?: return null
    return SimulationGrant(grant.id, requireNotNull(grant.requestSha256)).takeIf { inspect(it) == SimulationEvidence.UNUSED }
  }

  override fun inspect(grant: SimulationGrant) = trial.inspect(grant)

  override fun simulate(input: MappingInferenceInput, grant: SimulationGrant, dispatch: (() -> Boolean) -> Boolean) =
    attempt(input, grant, dispatch)

  override fun infer(input: MappingInferenceInput) = attempt(input, null) { consume -> consume() }

  private fun attempt(input: MappingInferenceInput, binding: SimulationGrant?, dispatch: (() -> Boolean) -> Boolean): MappingInferenceAttempt {
    val unavailable = MappingInferenceAttempt(MappingInferenceResult.Unavailable)
    val grant = trial.readGrant() ?: return unavailable
    if (grant.missionOnly != (binding != null) || (binding != null &&
        (source != MappingInferenceSource.SIMULATOR || grant.id != binding.trialId || grant.requestSha256 != binding.requestSha256))) return unavailable
    val params = MappingWire.params(input)
    var wireHash: String? = null
    var wireBytes = 0
    var responseIdHash: String? = null
    var httpStatus: Int? = null
    var modelReportedHash: String? = null
    var expectedModelVerified = false
    var standardTariffVerified = false
    var reportedUsage: ReportedUsage? = null
    var inputCeilingExceeded: Boolean? = null
    val transport = OkHttpClient.Builder().proxy(Proxy.NO_PROXY)
      .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
      .callTimeout(Duration.ofSeconds(30))
      .addInterceptor { chain ->
        val original = chain.request()
        val serialized = original.body ?: throw Refused()
        if (serialized.contentLength() !in 1L..65_536L) throw Refused()
        val bytes = Buffer().use { buffer -> serialized.writeTo(buffer); buffer.readByteArray() }
        val hash = digest(bytes)
        if (original.method != "POST" || original.url.toString() != "$endpoint/chat/completions" ||
          !dispatch { grant.consume(bytes.size, hash) }) throw Refused()
        val outbound = original.newBuilder().header("X-Client-Request-Id", grant.id.toString())
        if (source != MappingInferenceSource.SIMULATOR) {
          val key = System.getenv("RITOMER_OPENAI_TRIAL_KEY")?.takeIf { it.isNotBlank() } ?: throw Refused()
          outbound.header("Authorization", "Bearer $key")
        }
        wireHash = hash
        wireBytes = bytes.size
        // One immutable body; a 503 / Retry-After: 0 cannot cause an HTTP follow-up.
        val body = object : RequestBody() {
          override fun contentType() = serialized.contentType()
          override fun contentLength() = bytes.size.toLong()
          override fun writeTo(sink: BufferedSink) { sink.write(bytes) }
          override fun isOneShot() = true
        }
        val response = chain.proceed(outbound.post(body).build())
        httpStatus = response.code
        try {
          if (response.code != 200) throw UpstreamUnavailable()
          // OkHttp has already decoded transparent gzip. Reject any remaining encoding.
          val encoding = response.header("Content-Encoding")
          val decoded = response.body?.source() ?: throw BadResponse()
          if ((encoding != null && !encoding.equals("identity", ignoreCase = true)) ||
            decoded.request(MAX_RESPONSE_BYTES + 1)) throw BadResponse()
          response
        } catch (error: IOException) {
          response.close()
          throw error
        }
      }.build()
    val started = System.nanoTime()
    val client = OpenAIOkHttpClient.builder().okHttpClient(transport).baseUrl(endpoint).apiKey("local-simulator")
      .maxRetries(0).timeout(Duration.ofSeconds(30)).logLevel(LogLevel.OFF).disableTelemetry(true).build()
    val result = try {
      client.chat().completions().withRawResponse().create(params).use { raw ->
        // A single bounded tree, with duplicate, trailing-token and depth checks for both envelopes.
        val reply = mapper.readTree(raw.body()) ?: throw BadResponse()
        val model = reply.path("model").textValue()?.takeIf { it.isNotBlank() }
        modelReportedHash = model?.let { digest(it.toByteArray(Charsets.UTF_8)) }
        expectedModelVerified = model == MODEL
        val tier = reply.path("service_tier")
        standardTariffVerified = expectedModelVerified && tier.textValue() == "default"
        val usage = reply.path("usage")
        val counts = readUsage(usage)
        reportedUsage = counts
        inputCeilingExceeded = counts?.let { it.input > grant.inputCeiling.toBigInteger() }
        val id = reply.path("id").textValue()?.takeIf { it.isNotBlank() && it.length <= 256 } ?: throw BadResponse()
        responseIdHash = digest(id.toByteArray(Charsets.UTF_8))
        if (!expectedModelVerified || (!tier.isMissingNode && !standardTariffVerified) ||
          (!usage.isMissingNode && !usage.isNull && counts == null) || inputCeilingExceeded == true ||
          (counts != null && counts.output > MAX_OUTPUT_TOKENS.toBigInteger())) throw BadResponse()
        val choices = reply.path("choices")
        val choice = choices.path(0)
        val message = choice.path("message")
        if (!choices.isArray || choices.size() != 1 ||
          choice.path("finish_reason").textValue() != "stop" || message.hasNonNull("refusal") ||
          message.path("role").textValue() != "assistant") MappingInferenceResult.Invalid
        else MappingWire.decode(message.path("content").textValue() ?: throw BadResponse(), input)
      }
    } catch (error: Exception) {
      val causes = generateSequence<Throwable>(error) { it.cause }.toList()
      when {
        causes.any { it is InterruptedIOException } -> MappingInferenceResult.Timeout
        causes.any { it is BadResponse || it is JsonProcessingException || it is OpenAIInvalidDataException } -> MappingInferenceResult.Invalid
        error is IOException || error is OpenAIException -> MappingInferenceResult.Unavailable
        else -> throw error
      }
    } finally {
      client.close()
      transport.connectionPool.evictAll()
      transport.dispatcher.executorService.shutdown()
    }
    if (wireHash == null) return unavailable
    val elapsed = Duration.ofNanos(System.nanoTime() - started)
    val tags = arrayOf("source", source.name, "result", result.javaClass.simpleName)
    meters.timer("ritomer.mapping.trial.request", *tags).record(elapsed)
    val counts = reportedUsage
    val usageCost = counts?.takeIf { standardTariffVerified }?.estimatedCost(grant)
    if (counts != null) {
      meters.counter("ritomer.mapping.trial.tokens", "source", source.name, "direction", "input").increment(counts.input.toDouble())
      meters.counter("ritomer.mapping.trial.tokens", "source", source.name, "direction", "output").increment(counts.output.toDouble())
    }
    val receipt = mapOf("trialId" to grant.id.toString(), "source" to source.name, "result" to result.javaClass.simpleName,
      "modelRequested" to MODEL, "modelReportedSha256" to modelReportedHash,
      "modelVerified" to MODEL.takeIf { expectedModelVerified }, "expectedModelVerified" to expectedModelVerified,
      "sdkVersion" to "4.111.0",
      "prompt" to "mapping-suggestion-system-v1", "promptSha256" to PROMPT_SHA,
      "schema" to "mapping-provider-output-v1", "schemaSha256" to SCHEMA_SHA, "requestSha256" to wireHash,
      "requestBytes" to wireBytes, "httpStatus" to httpStatus, "responseIdSha256" to responseIdHash,
      "inputTokens" to counts?.input, "outputTokens" to counts?.output, "totalTokens" to counts?.total,
      "inputTokenCeiling" to grant.inputCeiling, "inputTokenCeilingExceeded" to inputCeilingExceeded,
      "providerMs" to elapsed.toMillis(), "costStatus" to if (usageCost == null) "UNKNOWN" else "ESTIMATED"
    ) + if (source == MappingInferenceSource.OPENAI_GLOBAL) {
      mapOf("currency" to "USD", "estimatedUsd" to usageCost, "costCeilingUsd" to grant.costCeiling)
    } else {
      mapOf("estimatedChf" to usageCost, "costCeilingChf" to grant.costCeiling)
    }
    return try {
      grant.saveReceipt(receipt)
      MappingInferenceAttempt(result, source, grant.id)
    } catch (_: IOException) {
      // The reservation survives even when the receipt cannot be written.
      unavailable
    }
  }

}

internal object MappingWire {
  private val mapper = trialJson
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

  fun params(input: MappingInferenceInput) = ChatCompletionCreateParams.builder().model(MODEL).store(false).maxCompletionTokens(MAX_OUTPUT_TOKENS)
      .serviceTier(ChatCompletionCreateParams.ServiceTier.DEFAULT)
      .addSystemMessage(prompt).addUserMessage(mapper.writeValueAsString(input)).responseFormat(format).build()

  fun decode(content: String, input: MappingInferenceInput): MappingInferenceResult {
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

  fun pinnedText(name: String, sha: String): String {
    val text = ClassPathResource("ai/$name").inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }.replace("\r\n", "\n")
    require(digest(text.toByteArray(Charsets.UTF_8)) == sha) {
      "Pinned local inference resource changed: $name"
    }
    return text
  }
}
