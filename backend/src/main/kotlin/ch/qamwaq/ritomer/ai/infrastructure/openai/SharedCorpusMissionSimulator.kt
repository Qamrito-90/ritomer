package ch.qamwaq.ritomer.ai.infrastructure.openai

import ch.qamwaq.ritomer.ai.access.*
import com.openai.client.okhttp.OpenAIOkHttpClient
import com.openai.core.LogLevel
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.stereotype.Component
import java.util.UUID

/** The terminal interceptor consumes the SDK's actual body locally. There is no call to chain.proceed. */
@Component
@Profile("shared-internal")
@ConditionalOnProperty(name = ["ritomer.missions.enabled"], havingValue = "true")
class SharedCorpusMissionSimulator : MissionSimulationAccess {
  private val cases = trialJson.readTree(MappingWire.pinnedText("m4-synthetic-cases-v1.json",
    "5dc061c76ddeafe92a3d029cf9b149d7d5c759059cdf1affb9fc62db113f3150")).required("cases")
    .associateBy { it.required("accountCode").asText() }

  override fun currentGrant(): SimulationGrant? = null
  override fun grantFor(input: MappingInferenceInput): SimulationGrant? {
    val row = cases[input.accountCode]?.takeIf { it.required("accountLabel").asText() == input.sanitizedAccountLabel } ?: return null
    return SimulationGrant(UUID.randomUUID(), row.required("requestSha256").asText())
  }

  // The mission repository is the authority for shared transport receipts.
  override fun inspect(grant: SimulationGrant) = SimulationEvidence.UNCERTAIN

  override fun simulate(input: MappingInferenceInput, grant: SimulationGrant, dispatch: (() -> Boolean) -> Boolean): MappingInferenceAttempt {
    val row = cases[input.accountCode] ?: return MappingInferenceAttempt(MappingInferenceResult.Unavailable)
    var attempt = MappingInferenceAttempt(MappingInferenceResult.Unavailable)
    val transport = OkHttpClient.Builder().retryOnConnectionFailure(false).addInterceptor { chain ->
      val request = chain.request()
      val bytes = Buffer().use { buffer -> requireNotNull(request.body).writeTo(buffer); buffer.readByteArray() }
      if (bytes.size in 1..65536 && digest(bytes) == grant.requestSha256 &&
        row.required("requestSha256").asText() == grant.requestSha256 && dispatch { true }) {
        val expected = row.required("expected").deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>()
        val evidence = if (expected.required("outcome").asText() == "SUGGESTION") listOf("ACCOUNT_LABEL", "TARGET_TAXONOMY") else listOf("ACCOUNT_LABEL")
        expected.set<com.fasterxml.jackson.databind.JsonNode>("evidenceCodes", trialJson.valueToTree(evidence))
        val output = trialJson.writeValueAsString(mapOf("result" to expected))
        attempt = MappingInferenceAttempt(MappingWire.decode(output, input), MappingInferenceSource.SIMULATOR, grant.trialId)
      }
      Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("Synthetic")
        .body("{}".toResponseBody()).build()
    }.build()
    val client = OpenAIOkHttpClient.builder().okHttpClient(transport).baseUrl("http://127.0.0.1/v1")
      .apiKey("local-simulator").maxRetries(0).logLevel(LogLevel.OFF).disableTelemetry(true).build()
    try {
      client.chat().completions().withRawResponse().create(MappingWire.params(input)).use { }
      return attempt
    } finally {
      client.close()
      transport.connectionPool.evictAll()
      transport.dispatcher.executorService.shutdown()
    }
  }
}
