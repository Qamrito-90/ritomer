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

  @Test fun `missing mismatched and partial receipts cannot establish a result`() {
    val id = armSimulatedTrial(directory,missionHash=wireHash)
    val binding = ch.qamwaq.ritomer.ai.access.SimulationGrant(id,wireHash)
    assertThat(trial().inspect(binding).name).isEqualTo("UNUSED")
    val original = requireNotNull(trial().readGrant())
    armSimulatedTrial(directory,missionHash=wireHash)
    assertThat(trial().inspect(binding).name).isEqualTo("UNCERTAIN")
    original.consume(32,wireHash)
    assertThat(trial().inspect(binding).name).isEqualTo("CONSUMED")
    val path = directory.resolve("$id.receipt.json")
    Files.writeString(path,"{")
    assertThat(trial().inspect(binding).name).isEqualTo("UNCERTAIN")
    Files.writeString(path,"""{"trialId":"$id","source":"SIMULATOR","requestSha256":"wrong"}""")
    assertThat(trial().inspect(binding).name).isEqualTo("UNCERTAIN")
  }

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

  @Test fun globalChecksUsdBudgetAndExactBodyBeforeConsumption() {
    val id = armSimulatedTrial(directory)
    val path = directory.resolve("authorization.json")
    val global = OpenAiMappingTrial(directory, MappingInferenceSource.OPENAI_GLOBAL)
    val quote = (trialJson.readTree(path.toFile()) as com.fasterxml.jackson.databind.node.ObjectNode).apply {
      put("source", "OPENAI_GLOBAL")
      put("requestSha256", wireHash)
      put("inputTokenCeiling", 272_000)
      put("inputUsdPerMillion", "0.75")
      put("outputUsdPerMillion", "4.50")
      remove(listOf("maxChf", "chfPerUsd", "exchangeDate"))
      put("currency", "USD")
      put("maxUsd", "0.21")
    }
    fun save(change: com.fasterxml.jackson.databind.node.ObjectNode.() -> Unit = {}) {
      Files.write(path, trialJson.writeValueAsBytes(quote.deepCopy().apply(change)))
    }
    fun refused() {
      assertThat(global.readGrant()?.consume(3657, wireHash) ?: false).isFalse()
      assertThat(directory.resolve("$id.spent")).doesNotExist()
    }
    save { put("source", "OPENAI_EU") }; refused()
    save { put("source", "SIMULATOR") }; refused()
    save { remove("requestSha256") }; refused()
    save { put("requestSha256", "0".repeat(64)) }; refused()
    save { put("inputTokenCeiling", 65_536) }; refused()
    save { remove("currency") }; refused()
    save { put("currency", "CHF") }; refused()
    save { remove("maxUsd") }; refused()
    save { put("maxChf", "0.50") }; refused()
    save { put("maxUsd", "0.210001") }; refused()
    save { put("maxUsd", "0.205151999999") }; refused()
    save { remove("inputUsdPerMillion") }; refused()
    save { remove("outputUsdPerMillion") }; refused()
    save { put("outputUsdPerMillion", "0.45") }; refused()
    save { put("inputUsdPerMillion", "0.075") }; refused()
    save { put("maxUsd", "0.205152") }
    assertThat(OpenAiMappingTrial(directory, MappingInferenceSource.OPENAI_EU).readGrant()).isNull()
    assertThat(trial().readGrant()).isNull()
    val grant = requireNotNull(global.readGrant())
    assertThat(grant.cost(272_000, 256)).isEqualByComparingTo("0.205152")
    assertThat(grant.costCeiling).isEqualByComparingTo("0.205152")
    assertThat(grant.consume(65_537, wireHash)).isFalse()
    assertThat(grant.consume(65_536, wireHash)).isTrue()
    assertThat(requireNotNull(global.readGrant()).consume(3657, wireHash)).isFalse()
  }

  @Test fun previousChfGrantCannotSendOrOverwriteAnExistingReceiptAfterMigration() {
    val id = armSimulatedTrial(directory)
    val path = directory.resolve("authorization.json")
    val quote = (trialJson.readTree(path.toFile()) as com.fasterxml.jackson.databind.node.ObjectNode).apply {
      put("source", "OPENAI_EU")
      put("requestSha256", wireHash)
    }
    Files.write(path, trialJson.writeValueAsBytes(quote))
    val europe = requireNotNull(OpenAiMappingTrial(directory, MappingInferenceSource.OPENAI_EU).readGrant())
    assertThat(europe.cost(14, 3)).isEqualByComparingTo("0.0000264")
    assertThat(europe.consume(3657, wireHash)).isTrue()

    val global = OpenAiMappingTrial(directory, MappingInferenceSource.OPENAI_GLOBAL)
    quote.put("source", "OPENAI_GLOBAL").put("inputTokenCeiling", 272_000)
      .put("inputUsdPerMillion", "0.75").put("outputUsdPerMillion", "4.50")
      .put("maxChfPerUsd", "1").put("taxAndFeesCeilingChf", "0.02").put("maxChf", "0.50")
    Files.write(path, trialJson.writeValueAsBytes(quote))
    assertThat(global.readGrant()).isNull()

    val receipt = directory.resolve("$id.receipt.json")
    val previous = """{"source":"OPENAI_GLOBAL","costStatus":"ESTIMATED","estimatedChf":0.000024,"costCeilingChf":0.225152}"""
    Files.writeString(receipt, previous)
    quote.remove(listOf("maxChf", "chfPerUsd", "maxChfPerUsd", "taxAndFeesCeilingChf", "exchangeDate"))
    quote.put("currency", "USD").put("maxUsd", "0.21")
    Files.write(path, trialJson.writeValueAsBytes(quote))
    assertThat(requireNotNull(global.readGrant()).consume(3657, wireHash)).isFalse()
    assertThat(Files.readString(receipt)).isEqualTo(previous)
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
