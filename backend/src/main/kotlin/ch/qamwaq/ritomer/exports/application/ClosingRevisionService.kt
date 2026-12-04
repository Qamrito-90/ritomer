package ch.qamwaq.ritomer.exports.application

import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.exports.domain.ClosingRevision
import ch.qamwaq.ritomer.exports.infrastructure.local.LocalClosingReview
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.shared.application.*
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.http.HttpStatus
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException

@Service
@LocalClosingReview
class ClosingRevisionService(private val folders:ClosingFolderAccess,private val reopening:ClosingFolderRevisionAccess,
  private val revisions:ClosingRevisionRepository,private val packs:ExportPackRepository,private val audit:AuditTrail,
  private val correlation:AuditCorrelationContextProvider) {
  fun history(actor:TenantAccessContext,folder:UUID):List<ClosingRevision> {
    if(actor.effectiveRoles.none { it in setOf("MANAGER","ADMIN","ACCOUNTANT","REVIEWER") }) throw AccessDeniedException("Accès refusé.")
    folders.getRequired(actor.tenantId,folder)
    return revisions.history(actor.tenantId,folder)
  }

  @Transactional
  fun open(actor:TenantAccessContext,folder:UUID,command:UUID,pack:UUID,expected:Int,reason:String):ClosingRevision {
    if(actor.effectiveRoles.none { it=="MANAGER" || it=="ADMIN" }) throw AccessDeniedException("Réouverture réservée au responsable.")
    if(reason.isBlank() || reason.length>500) throw ResponseStatusException(HttpStatus.BAD_REQUEST,"Précisez le motif de correction.")
    folders.lockRequired(actor.tenantId,folder)
    val history=revisions.history(actor.tenantId,folder)
    history.find { it.commandId==command }?.let {
      if(it.actorId!=actor.actorUserId || it.reason!=reason || it.referencePack!=pack || it.number!=expected+1) conflict()
      return it
    }
    val latest=history.lastOrNull()
    if(expected!=(latest?.number?:0) || history.any { it.referencePack==pack } || (latest!=null && pack !in latest.packs)) conflict()
    packs.findById(actor.tenantId,folder,pack) ?: throw ResponseStatusException(HttpStatus.NOT_FOUND,"Pack de référence indisponible.")
    val prior=reopening.openCorrection(actor,folder)
    val result=ClosingRevision(expected+1,command,pack,actor.actorUserId,OffsetDateTime.now(ZoneOffset.UTC),reason,prior.at,prior.actorId)
    revisions.append(actor.tenantId,folder,result)
    audit.append(AppendAuditEventCommand(actor.tenantId,actor.actorUserId,actor.actorSubject,actor.effectiveRoles,
      correlation.currentCorrelationContext(),"closing.revision.opened","CLOSING_REVISION",command.toString(),
      mapOf("closingFolderId" to folder.toString(),"revision" to result.number,"referencePack" to pack.toString())))
    return result
  }
  private fun conflict():Nothing=throw ResponseStatusException(HttpStatus.CONFLICT,"La révision ou le pack de référence a changé.")
}
