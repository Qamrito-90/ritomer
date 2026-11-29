package ch.qamwaq.ritomer.ai.infrastructure.openai

import ch.qamwaq.ritomer.ai.access.MappingInferenceSource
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
      for (key in listOf("tariffDate", "exchangeDate")) {
        require(LocalDate.parse(row.required(key).textValue()) <= today)
      }
      val inputLimit = row.required("inputTokenCeiling")
      require(inputLimit.isInt && inputLimit.intValue() in 1..65_536)
      val binding = row.get("requestSha256")?.textValue()
      require(binding == null || binding.matches(Regex("[a-f0-9]{64}")))
      require(source != MappingInferenceSource.OPENAI_EU || binding != null)
      val cap = decimal(row, "maxChf")
      require(cap <= BigDecimal("0.10"))
      Grant(id, source, expires, directory, binding, inputLimit.intValue(),
        decimal(row, "inputUsdPerMillion"), decimal(row, "outputUsdPerMillion"), decimal(row, "chfPerUsd"), cap)
    } catch (_: IOException) {
      null
    } catch (_: RuntimeException) {
      null
    }
  }

  private fun decimal(row: JsonNode, key: String): BigDecimal {
    val value = row.required(key).textValue()
    require(value != null && value.matches(Regex("[0-9]{1,4}(\\.[0-9]{1,12})?")))
    return value.toBigDecimal().also { require(it.signum() > 0) }
  }

  data class Grant(
    val id: UUID, val source: MappingInferenceSource, val expires: Instant, val directory: Path,
    val requestSha256: String?, val inputCeiling: Int, val inputRate: BigDecimal,
    val outputRate: BigDecimal, val chfPerUsd: BigDecimal, val maxChf: BigDecimal
  ) {
    fun cost(input: Int, output: Int): BigDecimal =
      (inputRate * input.toBigDecimal() + outputRate * output.toBigDecimal()) * chfPerUsd.scaleByPowerOfTen(-6)

    /** CREATE_NEW is exclusive across JVMs. Failure, crash or timeout never refunds the grant. */
    fun consume(wireBytes: Int, wireHash: String): Boolean {
      if (Instant.now() >= expires || wireBytes <= 0 || wireBytes + 1024 > inputCeiling ||
        (requestSha256 != null && wireHash != requestSha256) || cost(inputCeiling, 256) > maxChf) return false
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
