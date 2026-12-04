package ch.qamwaq.ritomer.financials.application

import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessStatus
import ch.qamwaq.ritomer.financials.domain.*
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.mapping.access.ManualMappingAccess
import ch.qamwaq.ritomer.mapping.access.CurrentManualMappingProjection
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessView
import ch.qamwaq.ritomer.shared.application.*
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.http.HttpStatus
import org.springframework.security.access.AccessDeniedException
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException

@Transactional(readOnly = true)
class AdjustmentJournalService(
  private val folders: ClosingFolderAccess, private val mapping: ManualMappingAccess,
  private val repository: AdjustmentJournalRepository, private val audit: AuditTrail,
  private val correlation: AuditCorrelationContextProvider
) {
  @Transactional(readOnly = true)
  fun list(actor: TenantAccessContext, folder: UUID): List<SavedAdjustment> {
    requireRole(actor, false)
    folders.getRequired(actor.tenantId, folder)
    return repository.latest(actor.tenantId, folder)
  }

  @Transactional
  fun save(actor: TenantAccessContext, folder: UUID, id: UUID, edit: DraftEdit): SavedAdjustment {
    requireRole(actor, true)
    val current = folders.lockRequired(actor.tenantId, folder)
    if (current.status != ClosingFolderAccessStatus.DRAFT) conflict("Le dossier est archivé.")
    val previous = repository.byCommand(actor.tenantId, folder, edit.commandId)
    if (previous != null) {
      if (previous.draftId != id || previous.authorId != actor.actorUserId || previous.revision != edit.expectedRevision + 1 ||
        previous.date != edit.date || previous.importVersion != edit.importVersion || previous.description != edit.description || previous.replacementFor != edit.replacementFor ||
        !sameLines(previous.lines, edit.lines)) conflict("Cette commande identifie une autre modification.")
      return previous
    }
    val projection = mapping.getCurrentProjection(actor.tenantId, folder)
    if (projection.latestImportVersion != edit.importVersion) conflict("La balance a changé.")
    val latest = repository.latest(actor.tenantId, folder).firstOrNull { it.draftId == id }
    if (repository.postings(actor.tenantId, folder).any { it.intent.draftId == id })
      conflict("Cette écriture a été appliquée. Une correction exige une contrepassation.")
    if (latest != null && latest.importVersion != edit.importVersion) conflict("Le brouillon appartient à une autre version de la balance.")
    if ((latest?.revision ?: 0) != edit.expectedRevision) conflict("Le brouillon a été modifié.")
    if (latest != null && latest.replacementFor != edit.replacementFor) conflict("Le rattachement de correction est immuable.")
    if (edit.replacementFor != null && latest == null && (
        repository.postings(actor.tenantId,folder).none { it.id==edit.replacementFor && it.kind==PostingKind.REVERSAL && it.importVersion==edit.importVersion } ||
        repository.latest(actor.tenantId,folder).any { it.replacementFor==edit.replacementFor }))
      conflict("Cette contrepassation est indisponible pour un remplacement.")
    val accounts = projection.lines.mapTo(hashSetOf()) { it.accountCode }
    if (edit.expectedRevision < 0 || edit.description.length > 500 || edit.lines.size !in 1..500 ||
      edit.lines.any { it.accountCode !in accounts || it.debit.signum() < 0 || it.credit.signum() < 0 } ||
      edit.date !in checkNotNull(current.periodStartOn)..checkNotNull(current.periodEndOn))
      throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Vérifier les comptes, les montants et la période.")
    val saved = SavedAdjustment(id, edit.expectedRevision + 1, edit.commandId, actor.actorUserId,
      OffsetDateTime.now(ZoneOffset.UTC), edit.importVersion, edit.date, edit.description, edit.lines, edit.replacementFor)
    repository.append(actor.tenantId, folder, saved)
    audit.append(AppendAuditEventCommand(actor.tenantId, actor.actorUserId, actor.actorSubject, actor.effectiveRoles,
      correlation.currentCorrelationContext(), "adjustment.draft.saved", "ADJUSTMENT_DRAFT", id.toString(),
      mapOf("closingFolderId" to folder.toString(), "revision" to saved.revision, "importVersion" to saved.importVersion)))
    return saved
  }

  @Transactional(readOnly = true)
  fun preview(actor: TenantAccessContext, folder: UUID, id: UUID, revision: Int): AdjustmentPreview {
    requireRole(actor, false)
    val current = folders.getRequired(actor.tenantId, folder)
    val draft = repository.latest(actor.tenantId, folder).firstOrNull { it.draftId == id }
      ?: throw ResponseStatusException(HttpStatus.NOT_FOUND)
    requireOpen(actor,folder,draft)
    return calculate(current, draft, PostingIntent(id, revision, date = draft.date),
      mapping.getCurrentProjection(actor.tenantId, folder), repository.postings(actor.tenantId, folder)).simulation
  }

  fun previewPosting(actor: TenantAccessContext, folder: UUID, intent: PostingIntent): PostingPreview {
    requireRole(actor, false)
    return postingPreview(actor, folder, folders.getRequired(actor.tenantId, folder), intent, repository.postings(actor.tenantId, folder))
  }

  @Transactional
  fun post(actor: TenantAccessContext, folder: UUID, intent: PostingIntent, command: UUID, previewHash: String): Posting {
    requireRole(actor, true)
    val current = folders.lockRequired(actor.tenantId, folder)
    if (current.status != ClosingFolderAccessStatus.DRAFT) conflict("Le dossier est archivé.")
    val postings = repository.postings(actor.tenantId, folder)
    postings.find { it.commandId == command }?.let {
      if (it.intent != intent || it.authorId != actor.actorUserId || it.previewHash != previewHash)
        conflict("Cette commande identifie une autre écriture.")
      return it
    }
    val fresh = postingPreview(actor, folder, current, intent, postings)
    if (fresh.hash != previewHash) conflict("Les données ont changé. Actualisez l’aperçu.")
    val draft = repository.latest(actor.tenantId, folder).single { it.draftId == intent.draftId }
    val basis = fresh.simulation.basis
    val posting = Posting(UUID.randomUUID(), command, previewHash, basis.importVersion, basis.journalRevision + 1,
      actor.actorUserId, OffsetDateTime.now(ZoneOffset.UTC), intent, effectiveLines(draft, intent))
    repository.appendPosting(actor.tenantId, folder, posting)
    record(actor, folder, if (intent.originalId == null) "adjustment.applied" else "adjustment.reversed", posting.id,
      mapOf("draftId" to intent.draftId.toString(), "draftRevision" to intent.draftRevision, "importVersion" to basis.importVersion,
        "journalRevision" to posting.journalRevision, "commandId" to command.toString(), "previewHash" to fresh.hash))
    return posting
  }

  private fun postingPreview(actor: TenantAccessContext, folder: UUID, current: ClosingFolderAccessView,
    intent: PostingIntent, postings: List<Posting>): PostingPreview {
    val draft = repository.latest(actor.tenantId, folder).find { it.draftId == intent.draftId }
      ?: throw ResponseStatusException(HttpStatus.NOT_FOUND)
    requireOpen(actor,folder,draft)
    return calculate(current, draft, intent, mapping.getCurrentProjection(actor.tenantId, folder), postings)
  }

  private fun effectiveLines(draft: SavedAdjustment, intent: PostingIntent): List<JournalLine> =
    if (intent.originalId == null) draft.lines else draft.lines.map { JournalLine(it.accountCode, it.credit, it.debit) }

  private fun calculate(folder: ClosingFolderAccessView, draft: SavedAdjustment, intent: PostingIntent,
    projection: CurrentManualMappingProjection, history: List<Posting>): PostingPreview {
    if (draft.revision != intent.draftRevision || draft.importVersion != projection.latestImportVersion)
      conflict("La version de l’écriture ou de la balance a changé.")
    val original = history.find { it.intent.draftId == draft.draftId && it.kind == PostingKind.APPLY }
    if (intent.originalId == null) {
      if (original != null) conflict("Cette écriture a déjà été appliquée.")
      if (intent.date != draft.date || intent.reason.isNotEmpty()) throw ResponseStatusException(HttpStatus.BAD_REQUEST)
    } else {
      if (original?.id != intent.originalId || history.any { it.intent.originalId == original.id })
        conflict("Écriture originale indisponible ou déjà contrepassée.")
      if (intent.reason.isBlank() || intent.reason.length > 500) throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Précisez le motif de la correction.")
    }
    val postings = history.filter { it.importVersion == draft.importVersion }
    val adjusted = projection.lines.groupBy { it.accountCode }.mapValues { (_, values) -> values.sumOf { it.debit - it.credit } }.toMutableMap()
    for (post in postings) for (line in post.lines) {
      val before = adjusted[line.accountCode] ?: conflict("Compte absent de la base active.")
      adjusted[line.accountCode] = before + line.debit - line.credit
    }
    val basis = AdjustmentBasis(draft.importVersion, postings.maxOfOrNull { it.journalRevision } ?: 0L)
    val simulation = try {
      AdjustmentJournal.preview(AdjustmentDraft(intent.date, draft.description, effectiveLines(draft, intent).map {
        AdjustmentLine(it.accountCode, it.debit, it.credit)
      }), checkNotNull(folder.periodStartOn), checkNotNull(folder.periodEndOn), basis, adjusted)
    } catch (ex: IllegalArgumentException) {
      throw ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, ex.message)
    }
    val targets = projection.mappings.associateBy { it.accountCode }
    val hash = fingerprint(buildList {
      addAll(listOf(folder.tenantId, folder.id, draft.replacementFor, draft.draftId, intent.draftRevision, basis.importVersion, basis.journalRevision,
        intent.originalId, intent.date, intent.reason, draft.description).map { it.toString() })
      for (impact in simulation.impacts.sortedBy { it.accountCode }) {
        add(impact.accountCode)
        add(targets[impact.accountCode]?.targetCode.orEmpty())
        add(impact.current.stripTrailingZeros().toPlainString())
        add(impact.movement.stripTrailingZeros().toPlainString())
      }
    })
    return PostingPreview(simulation, hash)
  }

  fun preparationBasis(actor: TenantAccessContext, folder: UUID): PreparationBasis {
    requireRole(actor, false)
    folders.getRequired(actor.tenantId, folder)
    val version = mapping.getCurrentProjection(actor.tenantId, folder).latestImportVersion ?: conflict("Importez une balance.")
    val postings = repository.postings(actor.tenantId, folder)
    val applied = postings.mapTo(hashSetOf()) { it.intent.draftId }
    val drafts = repository.latest(actor.tenantId, folder).filter { it.importVersion == version && it.draftId !in applied }.sortedBy { it.draftId }
    val dispositions = repository.dispositions(actor.tenantId,folder).associateBy { it.draftId to it.revision }
    val revisions = postings.filter { it.importVersion == version }.map { it.journalRevision }
    val hash = fingerprint(listOf(actor.tenantId.toString(), folder.toString(), version.toString(), (revisions.maxOrNull() ?: 0).toString()) +
      drafts.flatMap { listOf(it.draftId.toString(), it.revision.toString(), dispositions[it.draftId to it.revision]?.commandId.toString()) })
    return PreparationBasis(version, hash, drafts.filter { (it.draftId to it.revision) !in dispositions }.map { it.draftId })
  }

  private fun requireOpen(actor: TenantAccessContext,folder: UUID,draft: SavedAdjustment) {
    if (repository.dispositions(actor.tenantId,folder).any { it.draftId==draft.draftId && it.revision==draft.revision })
      conflict("Cette version du brouillon a été écartée.")
  }

  fun dispositions(actor: TenantAccessContext,folder: UUID): List<DraftDisposition> {
    requireRole(actor,false)
    folders.getRequired(actor.tenantId,folder)
    return repository.dispositions(actor.tenantId,folder)
  }

  @Transactional
  fun discard(actor: TenantAccessContext,folder: UUID,id: UUID,command: UUID,version: Int,revision: Int,reason: String): DraftDisposition {
    requireRole(actor,true)
    if (folders.lockRequired(actor.tenantId,folder).status!=ClosingFolderAccessStatus.DRAFT) conflict("Dossier archivé.")
    val old = repository.dispositions(actor.tenantId,folder)
    old.find { it.commandId==command }?.let {
      if (it.actorId==actor.actorUserId && it.reason==reason && it.draftId==id && it.revision==revision && it.importVersion==version) return it
      conflict("La commande identifie un autre traitement.")
    }
    if (reason.isBlank() || reason.length>500) throw ResponseStatusException(HttpStatus.BAD_REQUEST,"Précisez le motif.")
    if (old.any { it.draftId==id && it.revision==revision } || repository.postings(actor.tenantId,folder).any { it.intent.draftId==id } ||
      mapping.getCurrentProjection(actor.tenantId,folder).latestImportVersion!=version ||
      repository.latest(actor.tenantId,folder).none { it.draftId==id && it.revision==revision && it.importVersion==version })
      conflict("Brouillon obsolète ou déjà traité.")
    val result=DraftDisposition(command,id,revision,version,reason,actor.actorUserId,OffsetDateTime.now(ZoneOffset.UTC))
    repository.appendDisposition(actor.tenantId,folder,result)
    record(actor,folder,"adjustment.draft.discarded",id,mapOf("importVersion" to version,"revision" to revision,"commandId" to command.toString()))
    return result
  }

  @Transactional
  fun prepare(actor: TenantAccessContext, folder: UUID, command: UUID, hash: String, noEntries: Boolean, reason: String): Preparation {
    requireRole(actor, true)
    if (folders.lockRequired(actor.tenantId, folder).status != ClosingFolderAccessStatus.DRAFT) conflict("Le dossier est archivé.")
    repository.preparations(actor.tenantId, folder).find { it.commandId == command }?.let {
      if (it.authorId != actor.actorUserId || it.basisHash != hash || it.noEntries != noEntries || it.reason != reason)
        conflict("Cette commande identifie une autre déclaration.")
      return it
    }
    val basis = preparationBasis(actor, folder)
    if (basis.hash != hash) conflict("Le journal a changé.")
    if (reason.length > 500 || (basis.openDrafts.isNotEmpty() && (reason.isBlank() || noEntries)))
      conflict("Traitez les brouillons ouverts ou documentez leur maintien.")
    val hasPostings = repository.postings(actor.tenantId, folder).any { it.importVersion == basis.importVersion }
    if (noEntries == hasPostings) conflict("La déclaration doit correspondre aux écritures de cet exercice.")
    val declaration = Preparation(command, basis.importVersion, hash, noEntries, reason, actor.actorUserId, OffsetDateTime.now(ZoneOffset.UTC))
    repository.appendPreparation(actor.tenantId, folder, declaration)
    record(actor, folder, "adjustment.journal.prepared", command, mapOf("basisHash" to hash, "importVersion" to basis.importVersion,
      "noEntries" to noEntries, "openDrafts" to basis.openDrafts.map(UUID::toString)))
    return declaration
  }

  private fun fingerprint(parts: List<String>): String {
    val bytes = parts.joinToString("") { "${it.length}:$it" }.toByteArray(Charsets.UTF_8)
    return java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes))
  }

  private fun record(actor: TenantAccessContext, folder: UUID, action: String, id: UUID, evidence: Map<String, Any>) {
    audit.append(AppendAuditEventCommand(actor.tenantId, actor.actorUserId, actor.actorSubject, actor.effectiveRoles,
      correlation.currentCorrelationContext(), action, "ADJUSTMENT_JOURNAL", id.toString(), evidence + ("closingFolderId" to folder.toString())))
  }

  private fun sameLines(previous: List<JournalLine>, requested: List<JournalLine>): Boolean =
    previous.size == requested.size && previous.zip(requested).all { (left, right) ->
      left.accountCode == right.accountCode && left.debit.compareTo(right.debit) == 0 && left.credit.compareTo(right.credit) == 0
    }

  fun history(actor: TenantAccessContext, folder: UUID): List<Posting> {
    requireRole(actor, false)
    folders.getRequired(actor.tenantId, folder)
    return repository.postings(actor.tenantId, folder)
  }

  fun preparationHistory(actor: TenantAccessContext, folder: UUID): List<Preparation> {
    requireRole(actor, false)
    folders.getRequired(actor.tenantId, folder)
    return repository.preparations(actor.tenantId, folder)
  }

  private fun requireRole(actor: TenantAccessContext, write: Boolean) {
    val roles = if (write) setOf("ACCOUNTANT", "MANAGER", "ADMIN") else setOf("ACCOUNTANT", "MANAGER", "REVIEWER", "ADMIN")
    if (actor.effectiveRoles.none { it in roles }) throw AccessDeniedException("Accès au journal refusé.")
  }

  private fun conflict(message: String): Nothing = throw ResponseStatusException(HttpStatus.CONFLICT, message)
}
