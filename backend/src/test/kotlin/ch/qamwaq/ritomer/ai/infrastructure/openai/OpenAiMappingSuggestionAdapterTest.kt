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

/** Synthetic operator input; each new UUID represents a distinct test authorization. */
fun armSimulatedTrial(directory: java.nio.file.Path, maxChf: String = "0.10", missionHash: String? = null): java.util.UUID {
  val id = java.util.UUID.randomUUID()
  val today = java.time.LocalDate.now(java.time.ZoneOffset.UTC)
  val grant = mapOf("trialId" to id.toString(), "source" to "SIMULATOR",
    "expiresAt" to java.time.Instant.now().plusSeconds(3600).toString(),
    "tariffDate" to today.toString(), "exchangeDate" to today.toString(),
    "inputTokenCeiling" to 8192, "inputUsdPerMillion" to "0.825", "outputUsdPerMillion" to "4.95",
    "chfPerUsd" to "1.0", "maxChf" to maxChf) + if (missionHash == null) emptyMap() else mapOf("purpose" to "M3", "requestSha256" to missionHash)
  java.nio.file.Files.write(directory.resolve("authorization.json"), ObjectMapper().writeValueAsBytes(grant))
  return id
}

/** Test peer for the actual SDK HTTP transport. Never receives a real credential. */
class LocalMappingSimulator(
  private val server: HttpServer = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0),
  private val onReceived: (String, String) -> Unit = { _, _ -> }
) : AutoCloseable {
  private val mapper = ObjectMapper()
  val destinations = CopyOnWriteArrayList<String>()
  val port: Int get() = server.address.port
  val requests = CopyOnWriteArrayList<JsonNode>()
  val trialIds = CopyOnWriteArrayList<String>()
  val wireHashes = CopyOnWriteArrayList<String>()
  @Volatile var scenario = "suggestion"
  @Volatile var scenarioResult: Map<String, Any>? = null

  init {
    server.createContext("/v1/chat/completions") { exchange ->
      exchange.use {
        check(it.requestMethod == "POST" && it.requestURI.path == "/v1/chat/completions")
        val scheme = if (it is com.sun.net.httpserver.HttpsExchange) "https" else "http"
        destinations.add("$scheme://${it.requestHeaders.getFirst("Host")}${it.requestURI}")
        val bytesReceived = it.requestBody.readBytes()
        val request = mapper.readTree(bytesReceived)
        trialIds.add(it.requestHeaders.getFirst("X-Client-Request-Id") ?: "missing")
        wireHashes.add(digest(bytesReceived))
        requests.add(request)
        onReceived(it.requestHeaders.getFirst("X-Client-Request-Id") ?: "missing", digest(bytesReceived))
        val scenarioNow = scenario
        if (scenarioNow == "redirect") {
          it.responseHeaders.set("Location", "http://127.0.0.1:$port/v1/chat/completions")
          it.sendResponseHeaders(307, -1)
          return@use
        }
        if (scenarioNow == "retry-after") {
          it.responseHeaders.set("Retry-After", "0")
          it.sendResponseHeaders(503, -1)
          return@use
        }
        if (scenarioNow == "timeout") {
          Thread.sleep(32_000)
          return@use
        }
        val candidate = mapper.readTree(request.at("/messages/1/content").textValue()).path("candidates").first()
        val proposed = mapOf("outcome" to "SUGGESTION", "targetCode" to candidate["code"].textValue(),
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
          else -> scenarioResult ?: proposed
        }
        val content = if (scenarioNow == "invalid") "invalid" else mapper.writeValueAsString(mapOf("result" to row))
        val reportedInput = when (scenarioNow) {
          "input-over-ceiling" -> 8193
          "global-input-over-ceiling" -> 272_001
          else -> 14
        }
        val envelope = mapOf("id" to "sim-" + trialIds.last(), "object" to "chat.completion", "created" to 1,
          "model" to if (scenarioNow == "wrong-model") "wrong-pin" else request.path("model").textValue(),
          "service_tier" to "default",
          "choices" to listOf(mapOf("index" to 0, "finish_reason" to "stop",
            "message" to mapOf("role" to "assistant", "content" to content))),
          "usage" to mapOf("prompt_tokens" to reportedInput, "completion_tokens" to 3, "total_tokens" to reportedInput + 3))
        val entity = when (scenarioNow) {
          "no-usage" -> envelope - "usage"
          "no-tier" -> envelope - "service_tier"
          "wrong-tier" -> envelope + ("service_tier" to "priority")
          "inconsistent-usage" -> envelope + ("usage" to mapOf("prompt_tokens" to 14, "completion_tokens" to 3, "total_tokens" to 16))
          "gzip-too-large" -> envelope + ("padding" to "a".repeat(16_384))
          else -> envelope
        }
        val contentBytes = mapper.writeValueAsBytes(entity)
        val json = when (scenarioNow) {
          "gzip-limit" -> contentBytes + ByteArray(16_384 - contentBytes.size) { 32 }
          "gzip-limit-plus-one" -> contentBytes + ByteArray(16_385 - contentBytes.size) { 32 }
          else -> contentBytes
        }
        val bytes = if (scenarioNow.startsWith("gzip-")) {
          it.responseHeaders.set("Content-Encoding", "gzip")
          java.io.ByteArrayOutputStream().use { out ->
            java.util.zip.GZIPOutputStream(out).use { gzip -> gzip.write(json) }
            out.toByteArray()
          }
        } else json
        it.responseHeaders.set("Content-Type", "application/json")
        it.sendResponseHeaders(200, bytes.size.toLong())
        it.responseBody.write(bytes)
      }
    }
    server.start()
  }

  override fun close() = server.stop(0)
}

class OpenAiMappingSuggestionAdapterTest {
  private val simulator = LocalMappingSimulator()
  private val meters = SimpleMeterRegistry()
  @org.junit.jupiter.api.io.TempDir lateinit var state: java.nio.file.Path
  private val adapter get() = OpenAiMappingSuggestionAdapter(simulator.port, meters, state.toString(), false)
  private fun infer(): MappingInferenceResult {
    armSimulatedTrial(state)
    return adapter.infer(input).result
  }
  private val candidates = listOf(MappingInferenceCandidate("TEST.FIRST", "First test category"),
    MappingInferenceCandidate("TEST.SECOND", "Second test category"))
  private val input = MappingInferenceInput("1000", "Local Bank CHF", candidates)

  @Test fun `six M4 synthetic cases pin exact SDK bytes and decode expected outcomes on loopback`() {
    val catalog = ch.qamwaq.ritomer.mapping.access.currentMissionCatalog(
      ch.qamwaq.ritomer.mapping.application.ClasspathManualMappingTargetCatalog())
    val corpus = ObjectMapper().readTree(java.io.File("../evals/mapping/m4-synthetic-cases-v1.json"))
    val inputs = ch.qamwaq.ritomer.mapping.access.M4_SYNTHETIC_ACCOUNTS
    assertThat(catalog.candidates).hasSize(24)
    assertThat(catalog.version).isEqualTo(corpus["taxonomyVersion"].intValue())
    assertThat(corpus["cases"].associate { it["accountCode"].asText() to it["accountLabel"].asText() }).isEqualTo(inputs)
    assertThat(catalog.hash).isEqualTo(corpus["taxonomyHash"].asText())
    for (row in corpus["cases"]) {
      val account = row["accountCode"].asText()
      val input = MappingInferenceInput(account, inputs.getValue(account), catalog.candidates)
      val expected = row["expected"]
      val target = expected["targetCode"]?.asText()
      val outcome = if (target != null) MappingInferenceResult.Suggestion(target)
        else MappingInferenceResult.Abstention(AbstentionReason.valueOf(expected["abstentionReasonCode"].asText()))
      simulator.scenarioResult = if (target != null) mapOf("outcome" to "SUGGESTION", "targetCode" to target,
        "evidenceCodes" to listOf("ACCOUNT_LABEL", "TARGET_TAXONOMY")) else mapOf("outcome" to "ABSTENTION",
        "abstentionReasonCode" to expected["abstentionReasonCode"].asText(), "evidenceCodes" to listOf("ACCOUNT_LABEL"))
      armSimulatedTrial(state)
      assertThat(adapter.infer(input).result).isEqualTo(outcome)
      val wire = simulator.wireHashes.last()
      val fields = ObjectMapper().readTree(simulator.requests.last().at("/messages/1/content").textValue()).fieldNames().asSequence().toSet()
      assertThat(fields).containsExactlyInAnyOrder("accountCode", "sanitizedAccountLabel", "candidates")
      armSimulatedTrial(state, missionHash = wire)
      val grant = requireNotNull(adapter.currentGrant())
      assertThat(adapter.simulate(input, grant) { consume -> consume() }.result).isEqualTo(outcome)
      assertThat(adapter.inspect(grant).name).isEqualTo("RECEIPT")
      assertThat(wire).isEqualTo(row["requestSha256"].asText())
      val shared = SharedCorpusMissionSimulator()
      val bound = requireNotNull(shared.grantFor(input))
      var admissions = 0
      val local = shared.simulate(input, bound) { validate -> admissions++; validate() }
      assertThat(local.result).isEqualTo(outcome)
      assertThat(local.trialId).isEqualTo(bound.trialId)
      assertThat(shared.simulate(input, bound.copy(requestSha256 = "0".repeat(64))) { error("unknown hash dispatched") }.trialId).isNull()
      assertThat(admissions).isOne()
    }
  }

  @Test fun `mission grant binds exact request purpose UUID and local receipt`() {
    infer()
    val hash = simulator.wireHashes.single()
    armSimulatedTrial(state,missionHash=hash)
    val first = requireNotNull(adapter.currentGrant())
    armSimulatedTrial(state,missionHash=hash)
    val second = requireNotNull(adapter.currentGrant())
    assertThat(adapter.simulate(input,first) { consume -> consume() }.trialId).isNull()
    assertThat(adapter.infer(input).trialId).isNull()
    assertThat(adapter.simulate(input,second) { false }.trialId).isNull()
    assertThat(simulator.requests).hasSize(1)
    assertThat(adapter.simulate(input,second) { consume -> consume() }.trialId).isEqualTo(second.trialId)
    assertThat(adapter.inspect(second).name).isEqualTo("RECEIPT")
    assertThat(adapter.simulate(input,second) { consume -> consume() }.trialId).isNull()
    assertThat(simulator.requests).hasSize(2)
  }

  @AfterEach fun close() {
    simulator.close()
    meters.close()
  }

  @Test fun `real client emits strict schema and blind input then reads a reviewed suggestion`() {
    assertThat(infer()).isEqualTo(MappingInferenceResult.Suggestion("TEST.FIRST"))
    assertThat(simulator.destinations.single()).isEqualTo("http://127.0.0.1:${simulator.port}/v1/chat/completions")
    val wire = simulator.requests.single()
    val mapper = ObjectMapper()
    val data = mapper.readTree(wire.at("/messages/1/content").textValue())
    assertThat(data.fieldNames().asSequence().toSet()).isEqualTo(setOf("accountCode", "sanitizedAccountLabel", "candidates"))
    assertThat(data.get("candidates").size()).isEqualTo(2)
    assertThat(data.path("sanitizedAccountLabel").textValue()).isEqualTo("Local Bank CHF")
    assertThat(wire.get("store").booleanValue()).isFalse()
    assertThat(wire.at("/response_format/json_schema/strict").booleanValue()).isTrue()
    assertThat(wire.at("/messages/0/content").textValue()).doesNotContain("TEST.FIRST")
    assertThat(wire.get("model").textValue()).isEqualTo("gpt-5.4-mini-2026-03-17")
    assertThat(meters.get("ritomer.mapping.trial.tokens").tag("direction","input").counter().count()).isEqualTo(14.0)
    assertThat(meters.get("ritomer.mapping.trial.tokens").tag("direction","output").counter().count()).isEqualTo(3.0)
  }

  @Test fun `abstention and invalid evidence remain distinct`() {
    simulator.scenario = "abstention"
    assertThat(infer()).isEqualTo(MappingInferenceResult.Abstention(AbstentionReason.INSUFFICIENT_EVIDENCE))
    listOf("abstention-extra", "abstention-empty", "abstention-no-reason", "suggestion-missing",
      "suggestion-duplicate", "unknown", "invalid").forEach {
      simulator.scenario = it
      assertThat(infer()).describedAs(it).isEqualTo(MappingInferenceResult.Invalid)
    }
  }

  @Test fun `decoded size is bounded even with gzip and missing usage is unknown`() {
    for ((scenario, expected) in listOf("gzip-valid" to true, "gzip-limit" to true,
      "gzip-limit-plus-one" to false, "gzip-too-large" to false, "no-usage" to true)) {
      simulator.scenario = scenario
      val id = armSimulatedTrial(state)
      val result = adapter.infer(input)
      assertThat(result.result is MappingInferenceResult.Suggestion).isEqualTo(expected)
      val receipt = ObjectMapper().readTree(state.resolve("$id.receipt.json").toFile())
      if (scenario == "no-usage" || !expected) {
        assertThat(receipt.path("costStatus").asText()).isEqualTo("UNKNOWN")
        assertThat(receipt.path("estimatedChf").isNull).isTrue()
      }
    }
  }

  @Test fun `redirect and immediate retry-after cannot repeat a POST`() {
    for (scenario in listOf("redirect", "retry-after")) {
      simulator.scenario = scenario
      val previous = simulator.requests.size
      assertThat(infer()).isEqualTo(MappingInferenceResult.Unavailable)
      assertThat(simulator.requests).hasSize(previous + 1)
    }
  }

  private fun receiptAfterSingleSend(expected: MappingInferenceResult): JsonNode {
    val id = armSimulatedTrial(state)
    val before = simulator.requests.size
    val attempt = adapter.infer(input)
    assertThat(attempt.result).isEqualTo(expected)
    assertThat(attempt.trialId).isEqualTo(id)
    val file = state.resolve("$id.receipt.json")
    val saved = java.nio.file.Files.readAllBytes(file)
    assertThat(adapter.infer(input).result).isEqualTo(MappingInferenceResult.Unavailable)
    assertThat(simulator.requests).hasSize(before + 1)
    assertThat(simulator.trialIds.last()).isEqualTo(id.toString())
    assertThat(java.nio.file.Files.readAllBytes(file)).containsExactly(*saved)
    return ObjectMapper().readTree(saved).also { receipt ->
      assertThat(receipt.required("trialId").textValue()).isEqualTo(id.toString())
      assertThat(receipt.required("requestSha256").textValue()).isEqualTo(simulator.wireHashes.last())
      assertThat(receipt.required("costCeilingChf").decimalValue()).isEqualByComparingTo("0.0080256")
      assertThat(receipt.has("estimatedUsd") || receipt.has("costCeilingUsd") || receipt.has("currency")).isFalse()
    }
  }

  @Test fun `unverified model retains its redacted identifier and coherent usage without a price`() {
    simulator.scenario = "wrong-model"
    val receipt = receiptAfterSingleSend(MappingInferenceResult.Invalid)
    assertThat(receipt.required("modelReportedSha256").textValue()).isEqualTo(digest("wrong-pin".toByteArray()))
    assertThat(receipt.toString()).doesNotContain("wrong-pin")
    assertThat(receipt.required("expectedModelVerified").booleanValue()).isFalse()
    assertThat(receipt.required("modelVerified").isNull).isTrue()
    assertThat(receipt.required("inputTokens").intValue()).isEqualTo(14)
    assertThat(receipt.required("outputTokens").intValue()).isEqualTo(3)
    assertThat(receipt.required("totalTokens").intValue()).isEqualTo(17)
    assertThat(receipt.required("inputTokenCeilingExceeded").booleanValue()).isFalse()
    assertThat(receipt.required("costStatus").textValue()).isEqualTo("UNKNOWN")
    assertThat(receipt.required("estimatedChf").isNull).isTrue()
    assertThat(meters.get("ritomer.mapping.trial.tokens").tag("direction","input").counter().count()).isEqualTo(14.0)
  }

  @Test fun `input above the authorized ceiling is reported at observed usage and rejected`() {
    simulator.scenario = "input-over-ceiling"
    val receipt = receiptAfterSingleSend(MappingInferenceResult.Invalid)
    val model = "gpt-5.4-mini-2026-03-17"
    assertThat(receipt.required("modelReportedSha256").textValue()).isEqualTo(digest(model.toByteArray()))
    assertThat(receipt.required("expectedModelVerified").booleanValue()).isTrue()
    assertThat(receipt.required("modelVerified").textValue()).isEqualTo(model)
    assertThat(receipt.required("inputTokenCeiling").intValue()).isEqualTo(8192)
    assertThat(receipt.required("inputTokenCeilingExceeded").booleanValue()).isTrue()
    assertThat(receipt.required("inputTokens").intValue()).isEqualTo(8193)
    assertThat(receipt.required("outputTokens").intValue()).isEqualTo(3)
    assertThat(receipt.required("totalTokens").intValue()).isEqualTo(8196)
    assertThat(receipt.required("costStatus").textValue()).isEqualTo("ESTIMATED")
    assertThat(receipt.required("estimatedChf").decimalValue()).isEqualByComparingTo("0.006774075")
  }

  @Test fun `unconfirmed tariff and inconsistent usage cannot generate an estimated cost`() {
    for (scenario in listOf("no-tier", "wrong-tier", "inconsistent-usage")) {
      simulator.scenario = scenario
      val expected = if (scenario == "no-tier") MappingInferenceResult.Suggestion("TEST.FIRST") else MappingInferenceResult.Invalid
      val receipt = receiptAfterSingleSend(expected)
      assertThat(receipt.required("costStatus").textValue()).isEqualTo("UNKNOWN")
      assertThat(receipt.required("estimatedChf").isNull).isTrue()
      assertThat(receipt.required("inputTokens").isNull).isEqualTo(scenario == "inconsistent-usage")
      assertThat(receipt.required("inputTokenCeilingExceeded").isNull).isEqualTo(scenario == "inconsistent-usage")
    }
  }

  @Test fun `deadline returns an explicit timeout without inferred model usage or cost`() {
    simulator.scenario = "timeout"
    val receipt = receiptAfterSingleSend(MappingInferenceResult.Timeout)
    assertThat(receipt.required("expectedModelVerified").booleanValue()).isFalse()
    for (key in listOf("modelReportedSha256", "modelVerified", "inputTokens", "outputTokens", "totalTokens",
      "inputTokenCeilingExceeded", "estimatedChf")) {
      assertThat(receipt.required(key).isNull).describedAs(key).isTrue()
    }
    assertThat(receipt.required("costStatus").textValue()).isEqualTo("UNKNOWN")
  }
}
