package ch.qamwaq.ritomer.financials.application

import java.math.BigDecimal
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID

data class JournalLine(val accountCode: String,
  @get:com.fasterxml.jackson.databind.annotation.JsonSerialize(using=ch.qamwaq.ritomer.financials.access.JournalDecimalSerializer::class) val debit: BigDecimal,
  @get:com.fasterxml.jackson.databind.annotation.JsonSerialize(using=ch.qamwaq.ritomer.financials.access.JournalDecimalSerializer::class) val credit: BigDecimal
)
data class DraftEdit(
  val commandId: UUID, val expectedRevision: Int, val importVersion: Int,
  val date: LocalDate, val description: String, val lines: List<JournalLine>, val replacementFor: UUID? = null
)
data class SavedAdjustment(
  val draftId: UUID, val revision: Int, val commandId: UUID, val authorId: UUID,
  val savedAt: OffsetDateTime, val importVersion: Int, val date: LocalDate,
  val description: String, val lines: List<JournalLine>, val replacementFor: UUID? = null
)
data class DraftDisposition(val commandId: UUID, val draftId: UUID, val revision: Int, val importVersion: Int,
  val reason: String, val actorId: UUID, val savedAt: OffsetDateTime)

enum class PostingKind { APPLY, REVERSAL }

data class PostingIntent(
  val draftId: UUID, val draftRevision: Int, val originalId: UUID? = null,
  val date: LocalDate, val reason: String = ""
)

data class Posting(
  val id: UUID, val commandId: UUID, val previewHash: String, val importVersion: Int,
  val journalRevision: Long, val authorId: UUID, val savedAt: OffsetDateTime,
  val intent: PostingIntent, val lines: List<JournalLine>
) {
  val kind: PostingKind get() = if (intent.originalId == null) PostingKind.APPLY else PostingKind.REVERSAL
}

data class PostingPreview(val simulation: ch.qamwaq.ritomer.financials.domain.AdjustmentPreview, val hash: String)
data class PreparationBasis(val importVersion: Int, val hash: String, val openDrafts: List<UUID>)
data class Preparation(
  val commandId: UUID, val importVersion: Int, val basisHash: String, val noEntries: Boolean,
  val reason: String, val authorId: UUID, val savedAt: OffsetDateTime
)

interface AdjustmentJournalRepository {
  fun latest(tenant: UUID, folder: UUID): List<SavedAdjustment>
  fun byCommand(tenant: UUID, folder: UUID, command: UUID): SavedAdjustment?
  fun append(tenant: UUID, folder: UUID, saved: SavedAdjustment)
  fun postings(tenant: UUID, folder: UUID): List<Posting>
  fun appendPosting(tenant: UUID, folder: UUID, posting: Posting)
  fun preparations(tenant: UUID, folder: UUID): List<Preparation>
  fun appendPreparation(tenant: UUID, folder: UUID, preparation: Preparation)
  fun dispositions(tenant: UUID, folder: UUID): List<DraftDisposition>
  fun appendDisposition(tenant: UUID, folder: UUID, disposition: DraftDisposition)
}
