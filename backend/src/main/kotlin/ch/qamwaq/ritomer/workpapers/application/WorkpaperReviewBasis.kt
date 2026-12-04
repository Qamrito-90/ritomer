package ch.qamwaq.ritomer.workpapers.application

import ch.qamwaq.ritomer.financials.access.CurrentWorkpaperAnchor
import ch.qamwaq.ritomer.workpapers.domain.Workpaper
import java.security.MessageDigest
import java.time.OffsetDateTime
import java.util.UUID

data class WorkpaperBasisRecord(
  val workpaperId: UUID, val recordedAt: OffsetDateTime, val actor: UUID, val decision: String,
  val hash: String, val amount: String, val importVersion: Int, val taxonomyVersion: Int,
  val note: String, val reviewComment: String?, val documents: List<String>, val dependencyHash: String? = null
)

data class CorrectionRecipient(val id: UUID, val displayName: String?)

data class Submission(val actor: UUID, val event: UUID)

interface WorkpaperReviewBasis {
  fun submission(tenant: UUID, folder: UUID, paper: UUID): Submission?
  fun recipients(tenant: UUID, folder: UUID): Map<UUID, CorrectionRecipient>
  fun lock(tenant: UUID, folder: UUID)
  fun openCorrections(tenant: UUID, folder: UUID): Map<UUID,String>
  fun latest(tenant: UUID, folder: UUID): Map<UUID, WorkpaperBasisRecord>
  fun record(tenant: UUID, folder: UUID, record: WorkpaperBasisRecord)
}

internal fun WorkpaperBasisRecord?.covers(strict: String, dependency: String?): Boolean =
  this != null && decision == "REVIEWED" && (hash == strict || (dependency != null && dependencyHash == dependency))

internal fun workpaperHash(anchor: CurrentWorkpaperAnchor, note: Workpaper?, documents: List<DocumentSummary>, financial: String? = anchor.basisHash): String? {
  if (financial == null) return null
  val parts = mutableListOf(financial, note?.noteText.orEmpty())
  note?.evidences?.sortedBy { it.position }?.forEach { evidence ->
    parts += listOf(evidence.id, evidence.position, evidence.fileName, evidence.mediaType, evidence.sourceLabel,
      evidence.documentDate, evidence.verificationStatus, evidence.externalReference, evidence.checksumSha256).map { it?.toString().orEmpty() }
  }
  documents.sortedBy { it.id }.forEach { doc ->
    parts += listOf(doc.id.toString(),doc.checksumSha256,doc.verificationStatus.name,doc.reviewedAt?.toInstant()?.toString().orEmpty())
  }
  val bytes = parts.joinToString("") { "${it.length}:$it" }.toByteArray(Charsets.UTF_8)
  return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))
}
