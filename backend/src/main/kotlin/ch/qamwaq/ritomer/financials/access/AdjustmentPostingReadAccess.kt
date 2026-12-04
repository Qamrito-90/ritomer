package ch.qamwaq.ritomer.financials.access

import ch.qamwaq.ritomer.mapping.access.CurrentManualMappingProjection
import ch.qamwaq.ritomer.mapping.access.StructuredFinancialStatementEntry
import ch.qamwaq.ritomer.mapping.access.StructuredFinancialStatementProjection
import java.math.BigDecimal
import java.security.MessageDigest
import java.util.UUID

data class PostedMovement(val postingId: UUID, val accountCode: String, @get:com.fasterxml.jackson.databind.annotation.JsonSerialize(using=ch.qamwaq.ritomer.financials.access.JournalDecimalSerializer::class) val debit: BigDecimal,
  @get:com.fasterxml.jackson.databind.annotation.JsonSerialize(using=ch.qamwaq.ritomer.financials.access.JournalDecimalSerializer::class) val credit: BigDecimal,
  val draftId: UUID? = null, val draftRevision: Int? = null, val originalId: UUID? = null, val reason: String? = null,
  val date: java.time.LocalDate? = null, val actorId: UUID? = null, val savedAt: java.time.OffsetDateTime? = null, val description: String? = null,val replacementFor:UUID? = null)

data class AdjustmentSnapshot(
  val tenantId: UUID, val folderId: UUID, val importVersion: Int,
  val journalRevision: Long, val movements: List<PostedMovement>
) {
  private val byAccount = movements.groupBy { it.accountCode }
  private val totals = byAccount.mapValues { (_, values) -> values.sumOf { it.debit } to values.sumOf { it.credit } }

  fun adjusted(raw: CurrentManualMappingProjection): CurrentManualMappingProjection {
    require(raw.closingFolderId == folderId && raw.latestImportVersion == importVersion)
    check(raw.lines.map { it.accountCode }.toSet().containsAll(totals.keys))
    return raw.copy(lines = raw.lines.map { line -> totals[line.accountCode]?.let { (debit, credit) ->
      line.copy(debit = line.debit + debit, credit = line.credit + credit)
    } ?: line })
  }

  fun adjusted(raw: StructuredFinancialStatementProjection): StructuredFinancialStatementProjection {
    require(raw.closingFolderId == folderId && raw.latestImportVersion == importVersion)
    return raw.copy(mappedEntries = raw.mappedEntries.map { line -> totals[line.accountCode]?.let { (debit, credit) ->
      line.copy(debit = line.debit + debit, credit = line.credit + credit)
    } ?: line })
  }

  fun anchorFingerprint(taxonomy: Int, entries: List<StructuredFinancialStatementEntry>): String {
    return hashEntries(mutableListOf(tenantId.toString(),folderId.toString(),importVersion.toString(),taxonomy.toString()), entries)
  }

  fun dependencyFingerprint(taxonomy: Int, anchor: String, kind: String, currency: String?, entries: List<StructuredFinancialStatementEntry>): String? {
    if (currency.isNullOrBlank()) return null
    return hashEntries(mutableListOf("workpaper-dependencies-v2", tenantId.toString(), folderId.toString(), anchor, kind, taxonomy.toString(), currency), entries)
  }

  private fun hashEntries(fields: MutableList<String>, entries: List<StructuredFinancialStatementEntry>): String {
    for (line in entries.sortedBy { it.accountCode }) {
      fields += listOf(line.accountCode, line.targetCode, line.sectionCode, line.summaryBucketCode,
        line.debit.stripTrailingZeros().toPlainString(), line.credit.stripTrailingZeros().toPlainString())
      fields += byAccount[line.accountCode].orEmpty().map { it.postingId.toString() }.distinct().sorted()
    }
    val data = fields.joinToString("") { "${it.length}:$it" }.toByteArray(Charsets.UTF_8)
    return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data))
  }
}

fun interface AdjustmentPostingReadAccess {
  fun getSnapshot(tenant: UUID, folder: UUID, version: Int): AdjustmentSnapshot
}

internal fun AdjustmentPostingReadAccess?.snapshot(tenant: UUID, folder: UUID, version: Int?): AdjustmentSnapshot? {
  if (this == null || version == null) return null
  return getSnapshot(tenant, folder, version).also {
    check(it.tenantId == tenant && it.folderId == folder && it.importVersion == version && it.journalRevision >= 0)
  }
}

class JournalDecimalSerializer : com.fasterxml.jackson.databind.JsonSerializer<BigDecimal>() {
  override fun serialize(value: BigDecimal, generator: com.fasterxml.jackson.core.JsonGenerator, provider: com.fasterxml.jackson.databind.SerializerProvider) {
    generator.writeString(value.toPlainString())
  }
}
