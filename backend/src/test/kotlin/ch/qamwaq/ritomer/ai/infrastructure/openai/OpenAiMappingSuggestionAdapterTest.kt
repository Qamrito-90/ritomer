package ch.qamwaq.ritomer.ai.infrastructure.openai

import ch.qamwaq.ritomer.ai.access.AbstentionReason
import ch.qamwaq.ritomer.ai.access.MappingInferenceCandidate
import ch.qamwaq.ritomer.ai.access.MappingInferenceInput
import ch.qamwaq.ritomer.ai.access.MappingInferenceResult
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpServer
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test

/** Test peer for the actual SDK HTTP transport. Never receives a real credential. */
class LocalMappingSimulator : AutoCloseable {
  private val mapper = ObjectMapper()
  private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
  val port: Int get() = server.address.port
  val requests = CopyOnWriteArrayList<JsonNode>()
  @Volatile var scenario = "suggestion"

  init {
    server.createContext("/v1/chat/completions") { exchange ->
      exchange.use {
        check(it.requestMethod == "POST" && it.requestURI.path == "/v1/chat/completions")
        val request = mapper.readTree(it.requestBody)
        requests.add(request)
        val scenarioNow = scenario
        if (scenarioNow == "retry-after") {
          it.responseHeaders.set("Retry-After", "0")
          it.sendResponseHeaders(503, -1)
          return@use
        }
        if (scenarioNow == "timeout") {
          Thread.sleep(2700)
          return@use
        }
        val proposed = mapOf("outcome" to "SUGGESTION", "targetCode" to TARGET,
          "evidenceCodes" to listOf("ACCOUNT_LABEL", "TARGET_TAXONOMY"))
        val abstain = mapOf("outcome" to "ABSTENTION", "abstentionReasonCode" to "INSUFFICIENT_EVIDENCE",
          "evidenceCodes" to listOf("ACCOUNT_LABEL"))
        val row = when (scenarioNow) {
          "abstention" -> abstain
          "abstention-extra" -> abstain + ("evidenceCodes" to listOf("ACCOUNT_LABEL", "TARGET_TAXONOMY"))
          "abstention-empty" -> abstain + ("evidenceCodes" to emptyList<String>())
          "abstention-no-reason" -> abstain - "abstentionReasonCode"
          "suggestion-missing" -> proposed + ("evidenceCodes" to listOf("ACCOUNT_LABEL"))
          "suggestion-duplicate" -> proposed + ("evidenceCodes" to listOf("ACCOUNT_LABEL", "ACCOUNT_LABEL"))
          "unknown" -> proposed + ("targetCode" to "UNKNOWN")
          else -> proposed
        }
        val content = if (scenarioNow == "invalid") "invalid" else mapper.writeValueAsString(mapOf("result" to row))
        val envelope = mapOf("id" to "local-response", "object" to "chat.completion", "created" to 1,
          "model" to if (scenarioNow == "wrong-model") "wrong-pin" else request.path("model").textValue(),
          "choices" to listOf(mapOf("index" to 0, "finish_reason" to "stop",
            "message" to mapOf("role" to "assistant", "content" to content))),
          "usage" to mapOf("prompt_tokens" to 14, "completion_tokens" to 3, "total_tokens" to 17))
        val bytes = mapper.writeValueAsBytes(envelope)
        it.responseHeaders.set("Content-Type", "application/json")
        it.sendResponseHeaders(200, bytes.size.toLong())
        it.responseBody.write(bytes)
      }
    }
    server.start()
  }

  override fun close() = server.stop(0)
  companion object { const val TARGET = "BS.ASSET.CASH_AND_EQUIVALENTS" }
}

class OpenAiMappingSuggestionAdapterTest {
  private val simulator = LocalMappingSimulator()
  private val meters = SimpleMeterRegistry()
  private val adapter = OpenAiMappingSuggestionAdapter(simulator.port, meters)
  private val candidates = listOf(MappingInferenceCandidate(LocalMappingSimulator.TARGET, "Liquid assets"),
    MappingInferenceCandidate("BS.ASSET.TRADE_RECEIVABLES", "Trade receivables"))
  private val input = MappingInferenceInput("1000", "Local Bank CHF", candidates)

  @AfterEach fun close() {
    adapter.close()
    simulator.close()
    meters.close()
  }

  @Test fun `real client emits strict schema and blind input then reads a reviewed suggestion`() {
    assertThat(adapter.infer(input)).isEqualTo(MappingInferenceResult.Suggestion(LocalMappingSimulator.TARGET))
    val wire = simulator.requests.single()
    val mapper = ObjectMapper()
    val data = mapper.readTree(wire.at("/messages/1/content").textValue())
    assertThat(data.fieldNames().asSequence().toSet()).isEqualTo(setOf("accountCode", "sanitizedAccountLabel", "candidates"))
    assertThat(data.get("candidates").size()).isEqualTo(2)
    assertThat(data.path("sanitizedAccountLabel").textValue()).isEqualTo("Local Bank CHF")
    assertThat(wire.get("store").booleanValue()).isFalse()
    assertThat(wire.at("/response_format/json_schema/strict").booleanValue()).isTrue()
    assertThat(wire.at("/messages/0/content").textValue()).doesNotContain(LocalMappingSimulator.TARGET)
    assertThat(wire.get("model").textValue()).isEqualTo("gpt-5.4-mini-2026-03-17")
    assertThat(meters.get("ritomer.mapping.local.tokens").tag("direction","input").counter().count()).isEqualTo(14.0)
    assertThat(meters.get("ritomer.mapping.local.tokens").tag("direction","output").counter().count()).isEqualTo(3.0)
  }

  @Test fun `abstention and invalid evidence remain distinct`() {
    simulator.scenario = "abstention"
    assertThat(adapter.infer(input)).isEqualTo(MappingInferenceResult.Abstention(AbstentionReason.INSUFFICIENT_EVIDENCE))
    listOf("abstention-extra", "abstention-empty", "abstention-no-reason", "suggestion-missing",
      "suggestion-duplicate", "unknown", "invalid", "wrong-model").forEach {
      simulator.scenario = it
      assertThat(adapter.infer(input)).describedAs(it).isEqualTo(MappingInferenceResult.Invalid)
    }
  }

  @Test fun `immediate retry-after cannot repeat a POST`() {
    simulator.scenario = "retry-after"
    assertThat(adapter.infer(input)).isEqualTo(MappingInferenceResult.Unavailable)
    assertThat(simulator.requests).hasSize(1)
  }

  @Test fun `deadline returns an explicit timeout`() {
    simulator.scenario = "timeout"
    assertThat(adapter.infer(input)).isEqualTo(MappingInferenceResult.Timeout)
    assertThat(simulator.requests).hasSize(1)
  }
}
