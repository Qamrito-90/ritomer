package ch.qamwaq.ritomer.exports.application

import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessStatus
import ch.qamwaq.ritomer.controls.access.ControlsReadModelAccess
import ch.qamwaq.ritomer.exports.domain.*
import ch.qamwaq.ritomer.exports.domain.ReviewConclusion
import ch.qamwaq.ritomer.exports.infrastructure.local.LocalClosingReview
import ch.qamwaq.ritomer.financials.access.FinancialSummaryReadModelAccess
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.shared.application.*
import ch.qamwaq.ritomer.workpapers.access.WorkpapersReadModelAccess
import com.fasterxml.jackson.databind.ObjectMapper
import java.security.MessageDigest
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.http.HttpStatus
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.*
import org.springframework.web.server.ResponseStatusException

@Service
@LocalClosingReview
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
class ClosingReviewService(private val folders:ClosingFolderAccess,private val controls:ControlsReadModelAccess,
  private val papers:WorkpapersReadModelAccess,private val financials:FinancialSummaryReadModelAccess,
  private val repository:ClosingReviewRepository,private val json:ObjectMapper,private val audit:AuditTrail,
  private val correlation:AuditCorrelationContextProvider,private val revisions:ClosingRevisionRepository,
  private val structured:ch.qamwaq.ritomer.financials.access.StructuredFinancialStatementsReadModelAccess?=null) {
  fun read(actor:TenantAccessContext,folder:UUID):ClosingReviewState {
    requireRole(actor,false)
    folders.getRequired(actor.tenantId,folder)
    return evaluate(actor,folder).first
  }

  @Transactional(isolation=Isolation.READ_COMMITTED)
  fun conclude(actor:TenantAccessContext,folder:UUID,command:UUID,basis:String):ReviewConclusion {
    requireRole(actor,true)
    val source=folders.lockRequired(actor.tenantId,folder)
    if(source.status!=ClosingFolderAccessStatus.DRAFT) conflict("Dossier archivé.")
    val (state,objects)=evaluate(actor,folder)
    state.history.find { it.commandId==command }?.let {
      if(it.actorId!=actor.actorUserId || it.basisHash!=basis) conflict("Cette commande identifie une autre conclusion.")
      return it
    }
    if(state.basisHash!=basis || state.blockers.isNotEmpty() || state.current) conflict("Relisez les points à traiter et la version courante.")
    val result=ReviewConclusion(command,actor.actorUserId,OffsetDateTime.now(ZoneOffset.UTC),basis,objects)
    repository.append(actor.tenantId,folder,result)
    audit.append(AppendAuditEventCommand(actor.tenantId,actor.actorUserId,actor.actorSubject,actor.effectiveRoles,
      correlation.currentCorrelationContext(),"closing.review.concluded","CLOSING_REVIEW",command.toString(),
      mapOf("closingFolderId" to folder.toString(),"basisHash" to basis)))
    return result
  }

  @Transactional(isolation=Isolation.READ_COMMITTED)
  fun resolve(actor:TenantAccessContext,folder:UUID,cmd:ResolveCorrection):CorrectionResolution {
    requireRole(actor,true)
    if(folders.lockRequired(actor.tenantId,folder).status!=ClosingFolderAccessStatus.DRAFT)conflict("Dossier archivé.")
    if(cmd.reason.isBlank() || cmd.reason.length>500)throw ResponseStatusException(HttpStatus.BAD_REQUEST,"Expliquez où la correction a été traitée.")
    val state=evaluate(actor,folder).first
    state.resolutions.find { it.command.commandId==cmd.commandId }?.let {
      if(it.command!=cmd || it.actor!=actor.actorUserId)conflict("Commande déjà utilisée.")
      return it
    }
    if(state.basisHash!=cmd.basisHash)conflict("Base modifiée.")
    val source=state.historical.find { !it.resolved && it.requestId==cmd.requestId }?:conflict("Demande indisponible.")
    val target=state.reviewedTargets.find { it.paper==cmd.targetPaper }?:conflict("La justification de destination doit être revue.")
    val result=CorrectionResolution(cmd,source.paper,target.basis,actor.actorUserId,OffsetDateTime.now(ZoneOffset.UTC))
    repository.resolve(actor.tenantId,folder,result)
    audit.append(AppendAuditEventCommand(actor.tenantId,actor.actorUserId,actor.actorSubject,actor.effectiveRoles,correlation.currentCorrelationContext(),
      "closing.review.correction.linked","CLOSING_REVIEW",cmd.commandId.toString(),mapOf("closingFolderId" to folder.toString(),"sourcePaper" to source.paper.toString(),"targetPaper" to target.paper.toString())))
    return result
  }

  private fun evaluate(actor:TenantAccessContext,folder:UUID):Pair<ClosingReviewState,Map<String,String>> {
    val checks=controls.getReadModel(actor,folder)
    val financial=financials.getReadModel(actor,folder)
    val notes=papers.getReadModel(actor,folder)
    val blockers=mutableListOf<String>()
    if(checks.closingFolderId!=folder.toString() || financial.closingFolderId!=folder.toString() || notes.closingFolderId!=folder.toString() ||
      checks.latestImportVersion==null || checks.latestImportVersion!=financial.latestImportVersion ||
      checks.latestImportVersion!=notes.latestImportVersion || financial.journalRevision==null) blockers += "Base de revue incomplète"
    if(checks.readiness!="READY") blockers += checks.controls.filter { it.status=="FAIL" }.map { it.message }.ifEmpty { listOf("Contrôles bloquants") }
    val objects=sortedMapOf<String,String>()
    val dependencies=mutableMapOf<String,String>()
    val localPrefix="dependency-v2/"
    objects["Balance et écritures"]=digest(listOf(financial.latestImportVersion,financial.journalRevision,financial.balanceSheetSummary,financial.incomeStatementSummary))
    structured?.getReadModel(actor,folder)?.comparison?.let { comparison ->
      objects["Comparatif des états"]=digest(listOf(comparison.current,comparison.prior,comparison.reason,comparison.amounts.toSortedMap()))
    }
    objects["Contrôles"]=digest(checks.controls.sortedBy { it.code })
    objects["Révision du dossier"]=digest(revisions.history(actor.tenantId,folder).lastOrNull()?.number ?: 0)
    val resolutions=repository.resolutions(actor.tenantId,folder)
    val targets=notes.items.mapNotNull { i ->
      val paper=i.workpaper
      if(i.isCurrentStructure && paper?.status=="REVIEWED" && i.decisionOnCurrentBasis==true && i.currentBasis!=null)
        ReviewedTarget(UUID.fromString(paper.id),i.anchorCode,digest(listOf(i.currentBasis,paper.reviewedAt,paper.reviewedByUserId))) else null
    }
    val historical=mutableListOf<HistoricalCorrection>()
    for (item in notes.items + notes.staleWorkpapers) {
      val resolved=if(!item.isCurrentStructure && item.correctionRequestId!=null && item.workpaper!=null) {
        val paper=UUID.fromString(item.workpaper.id)
        val receipt=resolutions.lastOrNull { it.sourcePaper==paper && it.command.requestId==item.correctionRequestId }
        val valid=receipt!=null && targets.any { it.paper==receipt.command.targetPaper && it.basis==receipt.targetBasis }
        historical+=HistoricalCorrection(item.correctionRequestId,paper,item.anchorCode,valid)
        objects["Traitement · "+item.correctionRequestId]=digest(listOf(receipt?.command?.commandId,valid))
        valid
      } else false
      if(!resolved && (item.correctionOpen || item.workpaper?.status=="CHANGES_REQUESTED")) blockers += "Correction demandée · " + item.anchorCode
      if(item.isCurrentStructure && item.currentBasis==null) blockers += "Source indisponible · " + item.anchorCode
      if(item.decisionOnCurrentBasis==false) blockers += "À revoir · " + item.anchorCode
      val label = "Justification · " + item.anchorCode
      item.dependencyBasis?.let { local ->
        dependencies[localPrefix + label] = digest(listOf(item.isCurrentStructure, local, item.workpaper?.status,
          item.workpaper?.reviewedAt, item.correctionOpen, item.decisionOnCurrentBasis))
      }
      objects[label]=digest(listOf(item.isCurrentStructure,item.currentBasis,item.workpaper?.status,
        item.workpaper?.reviewedAt,item.correctionOpen,item.decisionOnCurrentBasis))
    }
    val basis=digest(listOf(actor.tenantId,folder,objects))
    val history=repository.history(actor.tenantId,folder)
    val prior=history.lastOrNull()
    val changed = prior?.let { p ->
      (objects.keys + p.objects.keys.filterNot { it.startsWith(localPrefix) }).filter { label ->
        val key = localPrefix + label
        if (key in dependencies && key in p.objects) dependencies[key] != p.objects[key]
        else objects[label] != p.objects[label]
      }
    }.orEmpty()
    return ClosingReviewState(basis,blockers.distinct(),history,prior?.basisHash==basis && blockers.isEmpty(),changed,historical,targets,resolutions) to (objects + dependencies)
  }
  private fun digest(value:Any)=java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(value)))
  private fun requireRole(actor:TenantAccessContext,write:Boolean) {
    val roles=if(write) setOf("REVIEWER","MANAGER","ADMIN") else setOf("REVIEWER","MANAGER","ADMIN","ACCOUNTANT")
    if(actor.effectiveRoles.none { it in roles }) throw AccessDeniedException("Revue inaccessible.")
  }
  private fun conflict(message:String):Nothing=throw ResponseStatusException(HttpStatus.CONFLICT,message)
}
