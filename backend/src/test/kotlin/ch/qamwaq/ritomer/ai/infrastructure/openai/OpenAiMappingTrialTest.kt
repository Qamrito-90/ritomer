package ch.qamwaq.ritomer.ai.infrastructure.openai

import ch.qamwaq.ritomer.ai.access.MappingInferenceSource
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

class OpenAiMappingTrialTest {
  @TempDir lateinit var directory: Path
  private val wireHash = digest("synthetic complete body".toByteArray())
  private fun trial() = OpenAiMappingTrial(directory, MappingInferenceSource.SIMULATOR)

  @Test fun singleConsumptionSurvivesConcurrentOwnersAndReopening() {
    armSimulatedTrial(directory)
    val gate = CountDownLatch(1)
    val workers = Executors.newFixedThreadPool(2)
    try {
      val claims = List(2) {
        workers.submit(Callable {
          val grant = requireNotNull(trial().readGrant())
          gate.await()
          grant.consume(2700, wireHash)
        })
      }
      gate.countDown()
      assertThat(claims.map { it.get() }).containsExactlyInAnyOrder(true, false)
    } finally {
      workers.shutdownNow()
    }
    assertThat(requireNotNull(trial().readGrant()).consume(2700, wireHash)).isFalse()
  }

  @Test fun costsExpirySourceAndExactBodyFailClosed() {
    val file = directory.resolve("authorization.json")
    val id = armSimulatedTrial(directory, "0.000001")
    assertThat(requireNotNull(trial().readGrant()).consume(2700, wireHash)).isFalse()
    val original = trialJson.readTree(file.toFile()) as com.fasterxml.jackson.databind.node.ObjectNode
    fun write(change: com.fasterxml.jackson.databind.node.ObjectNode.() -> Unit) {
      Files.write(file, trialJson.writeValueAsBytes(original.deepCopy().apply(change)))
    }
    write { remove("inputUsdPerMillion") }
    assertThat(trial().readGrant()).isNull()
    write { put("expiresAt", "2020-01-01T00:00:00Z") }
    assertThat(trial().readGrant()).isNull()
    write { put("source", "OPENAI_EU") }
    assertThat(trial().readGrant()).isNull()
    assertThat(OpenAiMappingTrial(directory, MappingInferenceSource.OPENAI_EU).readGrant()).isNull()
    write { put("maxChf", "0.10"); put("requestSha256", "0".repeat(64)) }
    assertThat(requireNotNull(trial().readGrant()).consume(2700, wireHash)).isFalse()
    assertThat(directory.resolve("$id.spent")).doesNotExist()
  }
}
