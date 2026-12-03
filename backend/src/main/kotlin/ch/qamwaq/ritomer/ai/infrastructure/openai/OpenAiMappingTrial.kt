package ch.qamwaq.ritomer.ai.infrastructure.openai

import ch.qamwaq.ritomer.ai.access.MappingInferenceSource
import ch.qamwaq.ritomer.ai.access.SimulationEvidence
import ch.qamwaq.ritomer.ai.access.SimulationGrant
import com.fasterxml.jackson.core.JsonFactory
import com.fasterxml.jackson.core.StreamReadConstraints
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.io.IOException
import java.math.BigDecimal
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.LinkOption.NOFOLLOW_LINKS
import java.nio.file.Path
import java.nio.file.StandardOpenOption.CREATE_NEW
import java.nio.file.StandardOpenOption.WRITE
import java.security.MessageDigest
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.HexFormat
import java.util.UUID

internal val trialJson = ObjectMapper(JsonFactory.builder()
  .streamReadConstraints(StreamReadConstraints.builder().maxNestingDepth(32).maxNumberLength(32)
    .maxStringLength(16_384).build())
  .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).build())
  .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)

internal fun digest(bytes: ByteArray): String =
  HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

/** Operator-owned, persistent directory. Only the backend chooses the grant and marker paths. */
internal class OpenAiMappingTrial(private val directory: Path, private val source: MappingInferenceSource) {
  fun readGrant(): Grant? {
    if (!directory.isAbsolute || !Files.isDirectory(directory, NOFOLLOW_LINKS)) return null
    val path = directory.resolve("authorization.json")
    if (!Files.isRegularFile(path, NOFOLLOW_LINKS)) return null
    return try {
      val bytes = Files.newInputStream(path, NOFOLLOW_LINKS).use { it.readNBytes(4097) }
      if (bytes.size > 4096) return null
      val row = trialJson.readTree(bytes)
      val id = UUID.fromString(row.required("trialId").textValue())
      require(id.toString() == row["trialId"].textValue() && row.required("source").textValue() == source.name)
      val expires = Instant.parse(row.required("expiresAt").textValue())
      val now = Instant.now()
      require(now < expires && expires <= now.plusSeconds(48 * 3600))
      val today = LocalDate.now(ZoneOffset.UTC)
      require(LocalDate.parse(row.required("tariffDate").textValue()) <= today)
      val inputLimit = row.required("inputTokenCeiling")
      val global = source == MappingInferenceSource.OPENAI_GLOBAL
      require(inputLimit.isInt && if (global) inputLimit.intValue() == 272_000 else inputLimit.intValue() in 1..65_536)
      val binding = row.get("requestSha256")?.textValue()
      require(binding == null || binding.matches(Regex("[a-f0-9]{64}")))
      require(source == MappingInferenceSource.SIMULATOR || binding != null)

      val inputRate = decimal(row, "inputUsdPerMillion")
      val outputRate = decimal(row, "outputUsdPerMillion")
      val budgetLimit: BigDecimal
      val budgetUnitsPerUsd: BigDecimal
      if (global) {
        require(row.required("currency").textValue() == "USD")
        require(listOf("maxChf", "chfPerUsd", "maxChfPerUsd", "taxAndFeesCeilingChf", "exchangeDate").none(row::has))
        require(inputRate.compareTo(BigDecimal("0.75")) == 0 && outputRate.compareTo(BigDecimal("4.50")) == 0)
        budgetLimit = decimal(row, "maxUsd")
        require(budgetLimit <= BigDecimal("0.21"))
        budgetUnitsPerUsd = BigDecimal.ONE
      } else {
        require(LocalDate.parse(row.required("exchangeDate").textValue()) <= today)
        budgetLimit = decimal(row, "maxChf")
        require(budgetLimit <= BigDecimal("0.10"))
        budgetUnitsPerUsd = decimal(row, "chfPerUsd")
      }
      val purpose = row.get("purpose")?.textValue()
      require(!row.has("purpose") || (purpose == "M3" && source == MappingInferenceSource.SIMULATOR && binding != null))
      Grant(id, source, expires, directory, binding, inputLimit.intValue(), inputRate, outputRate, budgetUnitsPerUsd, budgetLimit, purpose == "M3")
    } catch (_: IOException) {
      null
    } catch (_: RuntimeException) {
      null
    }
  }

  fun inspect(binding: SimulationGrant): SimulationEvidence {
    val marker = directory.resolve("${binding.trialId}.spent")
    val receipt = directory.resolve("${binding.trialId}.receipt.json")
    if (source != MappingInferenceSource.SIMULATOR || !directory.isAbsolute || !Files.isDirectory(directory, NOFOLLOW_LINKS)) return SimulationEvidence.UNCERTAIN
    if (Files.notExists(marker, NOFOLLOW_LINKS) && Files.notExists(receipt, NOFOLLOW_LINKS)) {
      val grant = readGrant()
      return if (grant != null && grant.missionOnly && grant.id == binding.trialId &&
        grant.requestSha256 == binding.requestSha256) SimulationEvidence.UNUSED else SimulationEvidence.UNCERTAIN
    }
    if (!Files.isRegularFile(marker, NOFOLLOW_LINKS)) return SimulationEvidence.UNCERTAIN
    if (Files.notExists(receipt, NOFOLLOW_LINKS)) return SimulationEvidence.CONSUMED
    return try {
      if (!Files.isRegularFile(receipt, NOFOLLOW_LINKS)) return SimulationEvidence.UNCERTAIN
      val bytes = Files.newInputStream(receipt, NOFOLLOW_LINKS).use { it.readNBytes(8193) }
      if (bytes.size > 8192) return SimulationEvidence.UNCERTAIN
      val row = trialJson.readTree(bytes)
      if (row != null && row.isObject && row.path("trialId").asText() == binding.trialId.toString() &&
        row.path("source").asText() == source.name && row.path("requestSha256").asText() == binding.requestSha256 &&
        row.path("result").asText() in setOf("Suggestion","Abstention","Invalid","Timeout","Unavailable")) {
        SimulationEvidence.RECEIPT
      } else SimulationEvidence.UNCERTAIN
    } catch (_: IOException) { SimulationEvidence.UNCERTAIN }
  }

  private fun decimal(row: JsonNode, key: String): BigDecimal {
    val value = row.required(key).textValue()
    require(value != null && value.matches(Regex("[0-9]{1,4}(\\.[0-9]{1,12})?")))
    return value.toBigDecimal().also { require(it.signum() > 0) }
  }

  data class Grant(
    val id: UUID, val source: MappingInferenceSource, val expires: Instant, val directory: Path,
    val requestSha256: String?, val inputCeiling: Int, val inputRate: BigDecimal,
    val outputRate: BigDecimal, val budgetUnitsPerUsd: BigDecimal, val budgetLimit: BigDecimal, val missionOnly: Boolean = false
  ) {
    fun cost(input: Int, output: Int): BigDecimal =
      (inputRate * input.toBigDecimal() + outputRate * output.toBigDecimal()) * budgetUnitsPerUsd.scaleByPowerOfTen(-6)

    val costCeiling: BigDecimal get() = cost(inputCeiling, 256)

    /** CREATE_NEW is exclusive across JVMs. Failure, crash or timeout never refunds the grant. */
    fun consume(wireBytes: Int, wireHash: String): Boolean {
      if (Instant.now() >= expires || wireBytes !in 1..65_536 ||
        (source != MappingInferenceSource.OPENAI_GLOBAL && wireBytes + 1024 > inputCeiling) ||
        (requestSha256 != null && wireHash != requestSha256) || costCeiling > budgetLimit) return false
      return try {
        FileChannel.open(directory.resolve("$id.spent"), CREATE_NEW, WRITE, NOFOLLOW_LINKS).use { it.force(true) }
        true
      } catch (_: IOException) {
        false
      }
    }

    fun saveReceipt(receipt: Map<String, Any?>) {
      Files.write(directory.resolve("$id.receipt.json"), trialJson.writeValueAsBytes(receipt), CREATE_NEW, WRITE)
    }
  }
}
