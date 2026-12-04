package ch.qamwaq.ritomer.workpapers.application

import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessStatus
import ch.qamwaq.ritomer.controls.access.ClosingControlsSnapshot
import ch.qamwaq.ritomer.controls.access.ControlsAccess
import ch.qamwaq.ritomer.controls.access.ControlsBlocker
import ch.qamwaq.ritomer.controls.access.ControlsNextActionView
import ch.qamwaq.ritomer.controls.access.ControlsReadiness
import ch.qamwaq.ritomer.financials.access.CurrentWorkpaperAnchor
import ch.qamwaq.ritomer.financials.access.CurrentWorkpaperAnchorProjection
import ch.qamwaq.ritomer.financials.access.CurrentWorkpaperBreakdownType
import ch.qamwaq.ritomer.financials.access.CurrentWorkpaperStatementKind
import ch.qamwaq.ritomer.financials.access.WorkpaperAnchorAccess
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.shared.application.AppendAuditEventCommand
import ch.qamwaq.ritomer.shared.application.AuditCorrelationContextProvider
import ch.qamwaq.ritomer.shared.application.AuditTrail
import ch.qamwaq.ritomer.workpapers.domain.Document
import ch.qamwaq.ritomer.workpapers.domain.DocumentVerificationStatus
import ch.qamwaq.ritomer.workpapers.domain.Workpaper
import ch.qamwaq.ritomer.workpapers.domain.WorkpaperBreakdownType
import ch.qamwaq.ritomer.workpapers.domain.WorkpaperEvidence
import ch.qamwaq.ritomer.workpapers.domain.WorkpaperEvidenceVerificationStatus
import ch.qamwaq.ritomer.workpapers.domain.WorkpaperStatementKind
import ch.qamwaq.ritomer.workpapers.domain.WorkpaperStatus
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.http.HttpStatus
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.ResponseStatus

data class ClosingWorkpapers(
  val closingFolderId: UUID,
  val closingFolderStatus: String,
  val readiness: String,
  val latestImportVersion: Int?,
  val blockers: List<WorkpaperBlocker>,
  val nextAction: WorkpaperNextAction?,
  val summaryCounts: WorkpaperSummaryCounts,
  val items: List<WorkpaperItem>,
  val staleWorkpapers: List<WorkpaperItem>
)

data class WorkpaperSummaryCounts(
  val totalCurrentAnchors: Int,
  val withWorkpaperCount: Int,
  val readyForReviewCount: Int,
  val reviewedCount: Int,
  val staleCount: Int,
  val missingCount: Int
)

data class DocumentVerificationSummary(
  val documentsCount: Int,
  val unverifiedCount: Int,
  val verifiedCount: Int,
  val rejectedCount: Int
)

data class WorkpaperItem(
  val anchorCode: String,
  val anchorLabel: String,
  val summaryBucketCode: String,
  val statementKind: String,
  val breakdownType: String,
  val isCurrentStructure: Boolean,
  val workpaper: WorkpaperDetails?,
  val documents: List<DocumentSummary>,
  val documentVerificationSummary: DocumentVerificationSummary?,
  val accountCodes: List<String> = emptyList(),
  val adjustedNet: String? = null, val currentBasis: String? = null, val correctionOpen: Boolean = false, val correctionRequestId:String?=null,
  val decisionOnCurrentBasis: Boolean? = null, val previousReviewedAmount: String? = null, val correctionRecipientId:UUID? = null,
  val dependencyBasis: String? = null, val reviewedImportVersion: Int? = null, val correctionRecipientName: String? = null, val changedSources: List<String> = emptyList()
)

data class WorkpaperDetails(
  val id: UUID,
  val noteText: String,
  val status: WorkpaperStatus,
  val reviewComment: String?,
  val basisImportVersion: Int,
  val basisTaxonomyVersion: Int,
  val createdAt: OffsetDateTime,
  val createdByUserId: UUID,
  val updatedAt: OffsetDateTime,
  val updatedByUserId: UUID,
  val reviewedAt: OffsetDateTime?,
  val reviewedByUserId: UUID?,
  val evidences: List<WorkpaperEvidenceDetails>
)

data class WorkpaperEvidenceDetails(
  val id: UUID,
  val position: Int,
  val fileName: String,
  val mediaType: String,
  val documentDate: LocalDate?,
  val sourceLabel: String,
  val verificationStatus: WorkpaperEvidenceVerificationStatus,
  val externalReference: String?,
  val checksumSha256: String?
)

data class WorkpaperBlocker(
  val code: String,
  val message: String
)

data class WorkpaperNextAction(
  val code: String,
  val path: String,
  val actionable: Boolean
)

data class WorkpaperUpsertCommand(
  val noteText: String,
  val status: WorkpaperStatus,
  val evidences: List<WorkpaperEvidenceCommand>, val expectedBasis: String? = null, val expectedStatus: WorkpaperStatus? = null
)

data class WorkpaperEvidenceCommand(
  val position: Int,
  val fileName: String,
  val mediaType: String,
  val documentDate: LocalDate?,
  val sourceLabel: String,
  val verificationStatus: WorkpaperEvidenceVerificationStatus,
  val externalReference: String?,
  val checksumSha256: String?
)

data class WorkpaperReviewDecisionCommand(
  val decision: WorkpaperStatus,
  val comment: String?, val expectedBasis: String? = null
)

data class WorkpaperMutationResult(
  val item: WorkpaperItem,
  val outcome: WorkpaperMutationOutcome
)

enum class WorkpaperMutationOutcome {
  CREATED,
  UPDATED,
  NOOP
}

@Service
class WorkpaperService(
  private val controlsAccess: ControlsAccess,
  private val workpaperAnchorAccess: WorkpaperAnchorAccess,
  private val workpaperRepository: WorkpaperRepository,
  private val documentRepository: DocumentRepository,
  private val auditTrail: AuditTrail,
  private val auditCorrelationContextProvider: AuditCorrelationContextProvider,
  private val reviewBasis: WorkpaperReviewBasis? = null
) {
  @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
  fun getWorkpapers(access: TenantAccessContext, closingFolderId: UUID): ClosingWorkpapers {
    requireAnyRole(access, READ_ROLES, "workpapers read")

    val controls = controlsAccess.getSnapshot(access, closingFolderId)
    val currentAnchors = workpaperAnchorAccess.getCurrentAnchors(access.tenantId, closingFolderId)
    val persistedWorkpapers = workpaperRepository.findByClosingFolder(access.tenantId, closingFolderId)
    val persistedByAnchorCode = persistedWorkpapers.associateBy { it.anchorCode }
    val documentsByWorkpaperId = documentRepository.findByClosingFolder(access.tenantId, closingFolderId)
      .mapValues { (_, documents) -> documents.map { it.toSummary() } }
    val currentAnchorCodes = currentAnchors.anchors.asSequence().map { it.code }.toSet()

    val recipients = reviewBasis?.recipients(access.tenantId,closingFolderId).orEmpty()
    val openCorrections = reviewBasis?.openCorrections(access.tenantId,closingFolderId).orEmpty()
    val decisions = reviewBasis?.latest(access.tenantId, closingFolderId).orEmpty()
    val items = currentAnchors.anchors.map { anchor ->
      val workpaper = persistedByAnchorCode[anchor.code]
      val documents = workpaper?.let { documentsByWorkpaperId[it.id].orEmpty() }.orEmpty()
      val basis = workpaperHash(anchor, workpaper, documents)
      val record = workpaper?.let { decisions[it.id] }
      val dependency = workpaperHash(anchor, workpaper, documents, anchor.dependencyHash)
      val covered = basis != null && record.covers(basis, dependency)
      WorkpaperItem(
        dependencyBasis=dependency, reviewedImportVersion=record?.takeIf { it.decision=="REVIEWED" }?.importVersion,
        correctionRecipientId=workpaper?.let { recipients[it.id]?.id },
        correctionRecipientName=workpaper?.let { recipients[it.id]?.displayName },
        correctionRequestId=workpaper?.let { openCorrections[it.id] },
        correctionOpen = workpaper?.status == WorkpaperStatus.CHANGES_REQUESTED || workpaper?.id in openCorrections,
        currentBasis = basis, adjustedNet = anchor.statementAmount(),
        decisionOnCurrentBasis = if (basis != null && workpaper?.status == WorkpaperStatus.REVIEWED) covered else null,
        changedSources = if (record?.decision == "REVIEWED" && basis != null && !covered) buildList {
          if (record.importVersion != currentAnchors.latestImportVersion) add("Balance v" + record.importVersion + " → v" + currentAnchors.latestImportVersion)
          if (record.taxonomyVersion != currentAnchors.taxonomyVersion) add("Référentiel v" + record.taxonomyVersion + " → v" + currentAnchors.taxonomyVersion)
          if (anchor.adjustedNet?.compareTo(record.amount.toBigDecimal()) != 0) add("Solde de la rubrique modifié")
          if (record.note != workpaper.noteText) add("Texte de justification modifié")
          val prior = record.documents.map { it.split('/') }
          val current = documents.associateBy { it.id.toString() }
          if (prior.map { it[0] }.toSet() != current.keys || prior.any { it.size >= 2 && current[it[0]]?.checksumSha256 != it[1] }) add("Pièces justificatives modifiées")
          if (prior.any { it.size >= 3 && current[it[0]]?.let { doc -> doc.verificationStatus.name != it[2] } == true }) add("Vérification des pièces modifiée")
          if (isEmpty()) add("La base du poste a changé. Le détail historique de la modification est indisponible.")
        } else emptyList(),
        previousReviewedAmount = record?.takeIf { it.decision == "REVIEWED" }?.let { anchor.statementAmount(it.amount.toBigDecimal()) },
        anchorCode = anchor.code,
        anchorLabel = anchor.label,
        summaryBucketCode = anchor.summaryBucketCode,
        statementKind = anchor.statementKind.name,
        breakdownType = anchor.breakdownType.name,
        isCurrentStructure = true,
        accountCodes = anchor.accountCodes,
        workpaper = workpaper?.toDetails(),
        documents = documents,
        documentVerificationSummary = workpaper?.let { summarizeDocuments(documents) }
      )
    }

    val staleWorkpapers = persistedWorkpapers
      .filter { it.anchorCode !in currentAnchorCodes }
      .sortedWith(compareBy<Workpaper> { SUMMARY_BUCKET_ORDER.indexOf(it.summaryBucketCode).takeIf { index -> index >= 0 } ?: Int.MAX_VALUE }.thenBy { it.anchorCode })
      .map {
        val documents = documentsByWorkpaperId[it.id].orEmpty()
        WorkpaperItem(
          correctionRecipientId=recipients[it.id]?.id, correctionRecipientName=recipients[it.id]?.displayName, correctionRequestId=openCorrections[it.id],
          correctionOpen = it.status == WorkpaperStatus.CHANGES_REQUESTED || it.id in openCorrections,
          anchorCode = it.anchorCode,
          anchorLabel = it.anchorLabel,
          summaryBucketCode = it.summaryBucketCode,
          statementKind = it.statementKind.name,
          breakdownType = it.breakdownType.name,
          isCurrentStructure = false,
          workpaper = it.toDetails(),
          documents = documents,
          documentVerificationSummary = summarizeDocuments(documents)
        )
      }

    val withWorkpaperCount = items.count { it.workpaper != null }
    val readyForReviewCount = items.count { it.workpaper?.status == WorkpaperStatus.READY_FOR_REVIEW }
    val reviewedCount = items.count { it.workpaper?.status == WorkpaperStatus.REVIEWED && it.decisionOnCurrentBasis != false }

    return ClosingWorkpapers(
      closingFolderId = closingFolderId,
      closingFolderStatus = controls.closingFolderStatus.name,
      readiness = controls.readiness.name,
      latestImportVersion = currentAnchors.latestImportVersion,
      blockers = controls.blockers.map { it.toBlocker() },
      nextAction = controls.nextAction?.toNextAction(),
      summaryCounts = WorkpaperSummaryCounts(
        totalCurrentAnchors = items.size,
        withWorkpaperCount = withWorkpaperCount,
        readyForReviewCount = readyForReviewCount,
        reviewedCount = reviewedCount,
        staleCount = staleWorkpapers.size,
        missingCount = items.size - withWorkpaperCount
      ),
      items = items,
      staleWorkpapers = staleWorkpapers
    )
  }

  @Transactional
  fun upsert(
    access: TenantAccessContext,
    closingFolderId: UUID,
    anchorCode: String,
    command: WorkpaperUpsertCommand
  ): WorkpaperMutationResult {
    requireAnyRole(access, MAKER_ROLES, "workpaper upsert")
    val normalizedAnchorCode = normalizeRequired(anchorCode, "anchorCode")
    val normalizedNoteText = normalizeRequired(command.noteText, "noteText")
    if (command.status !in MAKER_ALLOWED_STATUSES) {
      throw WorkpaperBadRequestException("status is not accepted by maker upsert.")
    }

    reviewBasis?.lock(access.tenantId, closingFolderId)
    val controls = controlsAccess.getSnapshot(access, closingFolderId)
    ensureWritable(controls)
    val anchorProjection = workpaperAnchorAccess.getCurrentAnchors(access.tenantId, closingFolderId)
    val anchor = anchorProjection.anchors.find { it.code == normalizedAnchorCode }
      ?: throw WorkpaperConflictException("anchorCode is not part of the current structure.")
    val normalizedEvidences = normalizeEvidenceCommands(command.evidences)
    val existing = workpaperRepository.findByAnchorCode(access.tenantId, closingFolderId, normalizedAnchorCode)

    val docsBefore = existing?.let { documentRepository.findByWorkpaper(access.tenantId, it.id).map { doc -> doc.toSummary() } }.orEmpty()
    val hashBefore = workpaperHash(anchor, existing, docsBefore)
    if (command.expectedStatus != null && (command.expectedStatus != WorkpaperStatus.DRAFT ||
        command.status != WorkpaperStatus.DRAFT || command.expectedBasis == null || existing?.status != WorkpaperStatus.DRAFT)) {
      throw WorkpaperConflictException("La note ne peut plus être enregistrée automatiquement sur ce brouillon.")
    }
    checkExpectedBasis(hashBefore, command.expectedBasis)
    val reprepare = hashBefore != null && existing?.status == WorkpaperStatus.REVIEWED &&
      !reviewBasis?.latest(access.tenantId, closingFolderId)?.get(existing.id).covers(hashBefore, workpaperHash(anchor, existing, docsBefore, anchor.dependencyHash))

    if (existing == null) {
      val created = newWorkpaper(access, closingFolderId, anchorProjection, anchor, normalizedNoteText, command.status, normalizedEvidences)
      val persisted = workpaperRepository.create(created)
      persistBasis(access, persisted, anchor, emptyList(), anchorProjection)
      appendCreatedAudit(access, persisted)
      return WorkpaperMutationResult(persisted.toCurrentItem(anchor, emptyList()), WorkpaperMutationOutcome.CREATED)
    }

    val desired = existing.copy(
      noteText = normalizedNoteText,
      status = command.status,
      evidences = normalizedEvidences.toDomainEvidences(access.tenantId, existing.id, existing.evidences)
    )
    if (!reprepare && existing.sameMakerContentAs(desired)) {
      val documents = documentRepository.findByWorkpaper(access.tenantId, existing.id).map { it.toSummary() }
      return WorkpaperMutationResult(
        existing.toCurrentItem(anchor, documents),
        WorkpaperMutationOutcome.NOOP
      )
    }
    if (!reprepare && existing.status !in MAKER_EDITABLE_STATUSES) {
      throw WorkpaperConflictException("workpaper status does not allow maker-side edits.")
    }
    if (!reprepare && !WorkpaperStatusTransitions.isAllowedTransition(existing.status, command.status)) {
      throw WorkpaperConflictException("workpaper status transition is not allowed.")
    }

    val updated = workpaperRepository.update(
      desired.copy(
        reviewedAt = null, reviewedByUserId = null, reviewComment = null,
        updatedAt = OffsetDateTime.now(ZoneOffset.UTC),
        updatedByUserId = access.actorUserId,
        basisImportVersion = anchorProjection.requiredLatestImportVersion(),
        basisTaxonomyVersion = anchorProjection.taxonomyVersion
      )
    )
    persistBasis(access, updated, anchor, docsBefore, anchorProjection)
    appendUpdatedAudit(access, before = existing, after = updated)
    val documents = documentRepository.findByWorkpaper(access.tenantId, updated.id).map { it.toSummary() }
    return WorkpaperMutationResult(
      updated.toCurrentItem(anchor, documents),
      WorkpaperMutationOutcome.UPDATED
    )
  }

  @Transactional
  fun reviewDecision(
    access: TenantAccessContext,
    closingFolderId: UUID,
    anchorCode: String,
    command: WorkpaperReviewDecisionCommand
  ): WorkpaperMutationResult {
    requireAnyRole(access, REVIEWER_ROLES, "workpaper review")
    val normalizedAnchorCode = normalizeRequired(anchorCode, "anchorCode")
    if (command.decision !in REVIEW_ALLOWED_STATUSES) {
      throw WorkpaperBadRequestException("decision is not accepted by review-decision.")
    }
    val normalizedComment = when (command.decision) {
      WorkpaperStatus.CHANGES_REQUESTED -> normalizeRequired(command.comment, "comment")
      WorkpaperStatus.REVIEWED -> normalizeOptional(command.comment)
      else -> throw WorkpaperBadRequestException("decision is not accepted by review-decision.")
    }

    reviewBasis?.lock(access.tenantId, closingFolderId)
    val controls = controlsAccess.getSnapshot(access, closingFolderId)
    ensureWritable(controls)
    val anchorProjection = workpaperAnchorAccess.getCurrentAnchors(access.tenantId, closingFolderId)
    val anchor = anchorProjection.anchors.find { it.code == normalizedAnchorCode }
      ?: throw WorkpaperConflictException("anchorCode is not part of the current structure.")
    val existing = workpaperRepository.findByAnchorCode(access.tenantId, closingFolderId, normalizedAnchorCode)
      ?: throw WorkpaperNotFoundException("workpaper not found for current anchor.")
    val documents = documentRepository.findByWorkpaper(access.tenantId, existing.id).map { it.toSummary() }

    val sourceHash = workpaperHash(anchor, existing, documents)
    checkExpectedBasis(sourceHash, command.expectedBasis)
    if (existing.status == WorkpaperStatus.REVIEWED && sourceHash != null &&
        !reviewBasis?.latest(access.tenantId, closingFolderId)?.get(existing.id).covers(sourceHash, workpaperHash(anchor, existing, documents, anchor.dependencyHash)))
      throw WorkpaperConflictException("La justification doit être préparée sur sa nouvelle base.")
    val sameStatus = existing.status == command.decision
    val sameComment = existing.reviewComment == normalizedComment
    if (sameStatus && sameComment) {
      return WorkpaperMutationResult(
        existing.toCurrentItem(anchor, documents),
        WorkpaperMutationOutcome.NOOP
      )
    }
    if (!sameStatus && !WorkpaperStatusTransitions.isAllowedTransition(existing.status, command.decision)) {
      throw WorkpaperConflictException("workpaper status transition is not allowed.")
    }
    if (!sameStatus && existing.status != WorkpaperStatus.READY_FOR_REVIEW) {
      throw WorkpaperConflictException("review decisions require READY_FOR_REVIEW.")
    }
    if (!sameStatus && command.decision == WorkpaperStatus.REVIEWED && !documentsSatisfyReviewedGate(documents)) {
      throw WorkpaperConflictException("workpaper cannot transition to REVIEWED until document verification is complete.")
    }

    val reviewedAt = OffsetDateTime.now(ZoneOffset.UTC)
    val updated = workpaperRepository.update(
      existing.copy(
        status = command.decision,
        reviewComment = normalizedComment,
        reviewedAt = reviewedAt,
        reviewedByUserId = access.actorUserId,
        updatedAt = reviewedAt,
        updatedByUserId = access.actorUserId
      )
    )
    persistBasis(access, updated, anchor, documents, anchorProjection)
    appendReviewAudit(access, before = existing, after = updated)
    return WorkpaperMutationResult(
      updated.toCurrentItem(anchor, documents),
      WorkpaperMutationOutcome.UPDATED
    )
  }

  private fun checkExpectedBasis(current: String?, expected: String?) {
    if (current != expected) throw WorkpaperConflictException("La source a changé. Relisez la justification.")
  }

  private fun persistBasis(access: TenantAccessContext, item: Workpaper, anchor: CurrentWorkpaperAnchor, docs: List<DocumentSummary>, projection: CurrentWorkpaperAnchorProjection) {
    val basis = workpaperHash(anchor, item, docs) ?: return
    checkNotNull(reviewBasis).record(access.tenantId, item.closingFolderId, WorkpaperBasisRecord(item.id,item.updatedAt,
      access.actorUserId,item.status.name,basis,checkNotNull(anchor.adjustedNet).toPlainString(),checkNotNull(projection.latestImportVersion),
      projection.taxonomyVersion,item.noteText,item.reviewComment,docs.map { it.id.toString() + "/" + it.checksumSha256 + "/" + it.verificationStatus.name },
      workpaperHash(anchor, item, docs, anchor.dependencyHash)))
  }

  private fun newWorkpaper(
    access: TenantAccessContext,
    closingFolderId: UUID,
    anchorProjection: CurrentWorkpaperAnchorProjection,
    anchor: CurrentWorkpaperAnchor,
    noteText: String,
    status: WorkpaperStatus,
    evidences: List<WorkpaperEvidenceCommand>
  ): Workpaper {
    val now = OffsetDateTime.now(ZoneOffset.UTC)
    val workpaperId = UUID.randomUUID()
    return Workpaper(
      id = workpaperId,
      tenantId = access.tenantId,
      closingFolderId = closingFolderId,
      anchorCode = anchor.code,
      anchorLabel = anchor.label,
      summaryBucketCode = anchor.summaryBucketCode,
      statementKind = anchor.statementKind.toDomainStatementKind(),
      breakdownType = anchor.breakdownType.toDomainBreakdownType(),
      noteText = noteText,
      status = status,
      reviewComment = null,
      basisImportVersion = anchorProjection.requiredLatestImportVersion(),
      basisTaxonomyVersion = anchorProjection.taxonomyVersion,
      createdAt = now,
      createdByUserId = access.actorUserId,
      updatedAt = now,
      updatedByUserId = access.actorUserId,
      reviewedAt = null,
      reviewedByUserId = null,
      evidences = evidences.toDomainEvidences(access.tenantId, workpaperId)
    )
  }

  private fun ensureWritable(controls: ClosingControlsSnapshot) {
    if (controls.closingFolderStatus == ClosingFolderAccessStatus.ARCHIVED) {
      throw WorkpaperConflictException("Closing folder is archived and workpapers cannot be modified.")
    }
    if (controls.readiness != ControlsReadiness.READY) {
      throw WorkpaperConflictException("Workpapers can only be modified when controls.readiness is READY.")
    }
  }

  private fun appendCreatedAudit(access: TenantAccessContext, created: Workpaper) {
    auditTrail.append(
      AppendAuditEventCommand(
        tenantId = access.tenantId,
        actorUserId = access.actorUserId,
        actorSubject = access.actorSubject,
        actorRoles = access.effectiveRoles,
        correlation = auditCorrelationContextProvider.currentCorrelationContext(),
        action = WORKPAPER_CREATED_ACTION,
        resourceType = WORKPAPER_RESOURCE_TYPE,
        resourceId = created.id.toString(),
        metadata = mapOf(
          "closingFolderId" to created.closingFolderId.toString(),
          "anchorCode" to created.anchorCode,
          "status" to created.status.name,
          "basisImportVersion" to created.basisImportVersion,
          "basisTaxonomyVersion" to created.basisTaxonomyVersion,
          "evidenceCount" to created.evidences.size
        )
      )
    )
  }

  private fun appendUpdatedAudit(access: TenantAccessContext, before: Workpaper, after: Workpaper) {
    auditTrail.append(
      AppendAuditEventCommand(
        tenantId = access.tenantId,
        actorUserId = access.actorUserId,
        actorSubject = access.actorSubject,
        actorRoles = access.effectiveRoles,
        correlation = auditCorrelationContextProvider.currentCorrelationContext(),
        action = WORKPAPER_UPDATED_ACTION,
        resourceType = WORKPAPER_RESOURCE_TYPE,
        resourceId = after.id.toString(),
        metadata = mapOf(
          "closingFolderId" to after.closingFolderId.toString(),
          "anchorCode" to after.anchorCode,
          "status" to mapOf("before" to before.status.name, "after" to after.status.name),
          "noteText" to mapOf("before" to before.noteText, "after" to after.noteText),
          "basisImportVersion" to mapOf("before" to before.basisImportVersion, "after" to after.basisImportVersion),
          "basisTaxonomyVersion" to mapOf("before" to before.basisTaxonomyVersion, "after" to after.basisTaxonomyVersion),
          "evidenceCount" to mapOf("before" to before.evidences.size, "after" to after.evidences.size)
        )
      )
    )
  }

  private fun appendReviewAudit(access: TenantAccessContext, before: Workpaper, after: Workpaper) {
    val recipient = if (after.status == WorkpaperStatus.CHANGES_REQUESTED) reviewBasis?.submission(access.tenantId, after.closingFolderId, after.id) else null
    auditTrail.append(
      AppendAuditEventCommand(
        tenantId = access.tenantId,
        actorUserId = access.actorUserId,
        actorSubject = access.actorSubject,
        actorRoles = access.effectiveRoles,
        correlation = auditCorrelationContextProvider.currentCorrelationContext(),
        action = WORKPAPER_REVIEW_STATUS_CHANGED_ACTION,
        resourceType = WORKPAPER_RESOURCE_TYPE,
        resourceId = after.id.toString(),
        metadata = mapOf(
          "closingFolderId" to after.closingFolderId.toString(),
          "anchorCode" to after.anchorCode,
          "status" to mapOf("before" to before.status.name, "after" to after.status.name),
          "reviewComment" to mapOf("before" to before.reviewComment, "after" to after.reviewComment),
          "reviewedAt" to after.reviewedAt?.toString(),
          "reviewedByUserId" to after.reviewedByUserId?.toString()
        ) + (recipient?.let { mapOf("correctionRecipientId" to it.actor.toString(), "submissionEventId" to it.event.toString()) } ?: emptyMap())
      )
    )
  }

  private fun normalizeEvidenceCommands(evidences: List<WorkpaperEvidenceCommand>): List<WorkpaperEvidenceCommand> {
    val normalized = evidences.map { evidence ->
      WorkpaperEvidenceCommand(
        position = evidence.position,
        fileName = normalizeRequired(evidence.fileName, "evidences.fileName"),
        mediaType = normalizeRequired(evidence.mediaType, "evidences.mediaType").lowercase(),
        documentDate = evidence.documentDate,
        sourceLabel = normalizeRequired(evidence.sourceLabel, "evidences.sourceLabel"),
        verificationStatus = evidence.verificationStatus,
        externalReference = normalizeOptional(evidence.externalReference),
        checksumSha256 = normalizeChecksum(evidence.checksumSha256)
      )
    }.sortedBy { it.position }

    if (normalized.any { it.position <= 0 }) {
      throw WorkpaperBadRequestException("evidences.position must be greater than 0.")
    }
    if (normalized.groupBy { it.position }.any { (_, samePositions) -> samePositions.size > 1 }) {
      throw WorkpaperBadRequestException("evidences.position must be unique.")
    }
    return normalized
  }

  private fun normalizeChecksum(rawValue: String?): String? {
    val normalized = normalizeOptional(rawValue)?.lowercase() ?: return null
    if (!normalized.matches(CHECKSUM_PATTERN)) {
      throw WorkpaperBadRequestException("evidences.checksumSha256 must be a 64-character lowercase hex SHA-256.")
    }
    return normalized
  }

  private fun requireAnyRole(access: TenantAccessContext, allowedRoles: Set<String>, operation: String) {
    if (access.effectiveRoles.none { it in allowedRoles }) {
      throw AccessDeniedException("Insufficient role for $operation.")
    }
  }

  private fun normalizeRequired(rawValue: String?, fieldName: String): String =
    rawValue?.trim()?.takeUnless { it.isEmpty() }
      ?: throw WorkpaperBadRequestException("$fieldName must not be blank.")

  private fun normalizeOptional(rawValue: String?): String? =
    rawValue?.trim()?.takeUnless { it.isEmpty() }

  private fun List<WorkpaperEvidenceCommand>.toDomainEvidences(
    tenantId: UUID,
    workpaperId: UUID,
    existing: List<WorkpaperEvidence> = emptyList()
  ): List<WorkpaperEvidence> {
    val existingByPosition = existing.associateBy { it.position }
    return map { evidence ->
      WorkpaperEvidence(
        id = existingByPosition[evidence.position]?.id ?: UUID.randomUUID(),
        tenantId = tenantId,
        workpaperId = workpaperId,
        position = evidence.position,
        fileName = evidence.fileName,
        mediaType = evidence.mediaType,
        documentDate = evidence.documentDate,
        sourceLabel = evidence.sourceLabel,
        verificationStatus = evidence.verificationStatus,
        externalReference = evidence.externalReference,
        checksumSha256 = evidence.checksumSha256
      )
    }
  }

  private fun Workpaper.sameMakerContentAs(other: Workpaper): Boolean =
    noteText == other.noteText &&
      status == other.status &&
      evidences == other.evidences

  private fun Workpaper.toCurrentItem(anchor: CurrentWorkpaperAnchor, documents: List<DocumentSummary>): WorkpaperItem =
    WorkpaperItem(
      anchorCode = anchor.code,
      anchorLabel = anchor.label,
      summaryBucketCode = anchor.summaryBucketCode,
      statementKind = anchor.statementKind.name,
      breakdownType = anchor.breakdownType.name,
      isCurrentStructure = true,
      accountCodes = anchor.accountCodes, adjustedNet = anchor.statementAmount(),
      currentBasis = workpaperHash(anchor, this, documents),
      workpaper = toDetails(),
      documents = documents,
      documentVerificationSummary = summarizeDocuments(documents)
    )

  private fun summarizeDocuments(documents: List<DocumentSummary>): DocumentVerificationSummary =
    DocumentVerificationSummary(
      documentsCount = documents.size,
      unverifiedCount = documents.count { it.verificationStatus == DocumentVerificationStatus.UNVERIFIED },
      verifiedCount = documents.count { it.verificationStatus == DocumentVerificationStatus.VERIFIED },
      rejectedCount = documents.count { it.verificationStatus == DocumentVerificationStatus.REJECTED }
    )

  private fun documentsSatisfyReviewedGate(documents: List<DocumentSummary>): Boolean {
    if (documents.isEmpty()) {
      return true
    }

    val summary = summarizeDocuments(documents)
    return summary.unverifiedCount == 0 && summary.verifiedCount >= 1
  }

  private fun Document.toSummary(): DocumentSummary =
    DocumentSummary(
      id = id,
      fileName = fileName,
      mediaType = mediaType,
      byteSize = byteSize,
      checksumSha256 = checksumSha256,
      sourceLabel = sourceLabel,
      documentDate = documentDate,
      createdAt = createdAt,
      createdByUserId = createdByUserId,
      verificationStatus = verificationStatus,
      reviewComment = reviewComment,
      reviewedAt = reviewedAt,
      reviewedByUserId = reviewedByUserId
    )

  private fun Workpaper.toDetails(): WorkpaperDetails =
    WorkpaperDetails(
      id = id,
      noteText = noteText,
      status = status,
      reviewComment = reviewComment,
      basisImportVersion = basisImportVersion,
      basisTaxonomyVersion = basisTaxonomyVersion,
      createdAt = createdAt,
      createdByUserId = createdByUserId,
      updatedAt = updatedAt,
      updatedByUserId = updatedByUserId,
      reviewedAt = reviewedAt,
      reviewedByUserId = reviewedByUserId,
      evidences = evidences
        .sortedBy { it.position }
        .map {
          WorkpaperEvidenceDetails(
            id = it.id,
            position = it.position,
            fileName = it.fileName,
            mediaType = it.mediaType,
            documentDate = it.documentDate,
            sourceLabel = it.sourceLabel,
            verificationStatus = it.verificationStatus,
            externalReference = it.externalReference,
            checksumSha256 = it.checksumSha256
          )
        }
    )

  private fun ControlsBlocker.toBlocker(): WorkpaperBlocker =
    WorkpaperBlocker(code = code, message = message)

  private fun ControlsNextActionView.toNextAction(): WorkpaperNextAction =
    WorkpaperNextAction(code = code.name, path = path, actionable = actionable)

  private fun CurrentWorkpaperStatementKind.toDomainStatementKind(): WorkpaperStatementKind =
    when (this) {
      CurrentWorkpaperStatementKind.BALANCE_SHEET -> WorkpaperStatementKind.BALANCE_SHEET
      CurrentWorkpaperStatementKind.INCOME_STATEMENT -> WorkpaperStatementKind.INCOME_STATEMENT
    }

  private fun CurrentWorkpaperBreakdownType.toDomainBreakdownType(): WorkpaperBreakdownType =
    when (this) {
      CurrentWorkpaperBreakdownType.SECTION -> WorkpaperBreakdownType.SECTION
      CurrentWorkpaperBreakdownType.LEGACY_BUCKET_FALLBACK -> WorkpaperBreakdownType.LEGACY_BUCKET_FALLBACK
    }

  private fun CurrentWorkpaperAnchorProjection.requiredLatestImportVersion(): Int =
    latestImportVersion ?: throw WorkpaperConflictException("latestImportVersion is required to modify workpapers.")

  companion object {
    private val READ_ROLES = setOf("ACCOUNTANT", "REVIEWER", "MANAGER", "ADMIN")
    private val MAKER_ROLES = setOf("ACCOUNTANT", "MANAGER", "ADMIN")
    private val REVIEWER_ROLES = setOf("REVIEWER", "MANAGER", "ADMIN")
    private val MAKER_EDITABLE_STATUSES = setOf(WorkpaperStatus.DRAFT, WorkpaperStatus.CHANGES_REQUESTED)
    private val MAKER_ALLOWED_STATUSES = setOf(WorkpaperStatus.DRAFT, WorkpaperStatus.READY_FOR_REVIEW)
    private val REVIEW_ALLOWED_STATUSES = setOf(WorkpaperStatus.CHANGES_REQUESTED, WorkpaperStatus.REVIEWED)
    private val CHECKSUM_PATTERN = Regex("^[0-9a-f]{64}$")
    private val SUMMARY_BUCKET_ORDER = listOf("BS.ASSET", "BS.LIABILITY", "BS.EQUITY", "PL.REVENUE", "PL.EXPENSE")
  }
}

object WorkpaperStatusTransitions {
  private val allowedTransitions = setOf(
    WorkpaperStatus.DRAFT to WorkpaperStatus.READY_FOR_REVIEW,
    WorkpaperStatus.READY_FOR_REVIEW to WorkpaperStatus.CHANGES_REQUESTED,
    WorkpaperStatus.READY_FOR_REVIEW to WorkpaperStatus.REVIEWED,
    WorkpaperStatus.CHANGES_REQUESTED to WorkpaperStatus.DRAFT,
    WorkpaperStatus.CHANGES_REQUESTED to WorkpaperStatus.READY_FOR_REVIEW
  )

  fun isAllowedTransition(from: WorkpaperStatus, to: WorkpaperStatus): Boolean =
    (from to to) in allowedTransitions
}

@ResponseStatus(HttpStatus.BAD_REQUEST)
class WorkpaperBadRequestException(message: String) : RuntimeException(message)

@ResponseStatus(HttpStatus.CONFLICT)
class WorkpaperConflictException(message: String) : RuntimeException(message)

@ResponseStatus(HttpStatus.NOT_FOUND)
class WorkpaperNotFoundException(message: String) : RuntimeException(message)
