package ch.qamwaq.ritomer.closing.application
import ch.qamwaq.ritomer.closing.access.NextPeriodCreated
import ch.qamwaq.ritomer.closing.infrastructure.local.LocalClosingSuccessor
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.shared.application.*
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.context.ApplicationEventPublisher
import org.springframework.http.HttpStatus
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException

data class SuccessorPreview(val source:UUID,val sourceUpdatedAt:OffsetDateTime,val name:String,val externalRef:String?,
  val start:LocalDate,val end:LocalDate,val links:List<PeriodLink>)

@Service
@LocalClosingSuccessor
class ClosingFolderSuccessorService(private val folders:ClosingFolderService,private val repository:ClosingFolderRepository,
  private val successors:ClosingFolderSuccessorRepository,private val events:ApplicationEventPublisher,
  private val audit:AuditTrail,private val correlation:AuditCorrelationContextProvider) {
  fun preview(actor:TenantAccessContext,folder:UUID):SuccessorPreview {
    val source=folders.get(actor,folder)
    val start=source.periodEndOn.plusDays(1)
    return SuccessorPreview(folder,source.updatedAt,source.name,source.externalRef,start,start.plusYears(1).minusDays(1),
      successors.links(actor.tenantId,folder))
  }
  @Transactional
  fun create(actor:TenantAccessContext,folder:UUID,cmd:SuccessorCommand):PeriodLink {
    if(actor.effectiveRoles.none { it in setOf("ACCOUNTANT","MANAGER","ADMIN") }) throw AccessDeniedException("Création refusée.")
    val source=repository.lockForUpdate(folder,actor.tenantId)?:throw ClosingFolderNotFoundException(folder)
    val links=successors.links(actor.tenantId,folder).filter { it.source==folder }
    links.find { it.intent.commandId==cmd.commandId }?.let {
      if(it.actor!=actor.actorUserId || it.intent.sourceUpdatedAt.toInstant()!=cmd.sourceUpdatedAt.toInstant() || it.intent.copy(sourceUpdatedAt=cmd.sourceUpdatedAt)!=cmd) conflict()
      return it
    }
    if(cmd.sourceUpdatedAt.toInstant()!=source.updatedAt.toInstant() || links.any { cmd.start<=it.intent.end && cmd.end>=it.intent.start }) conflict()
    if(cmd.start<=source.periodEndOn || cmd.end<cmd.start || cmd.name.isBlank() || cmd.name.length>200 || (cmd.externalRef?.length?:0)>200)
      throw ResponseStatusException(HttpStatus.BAD_REQUEST,"Vérifiez l’identité et la période suivante.")
    val target=folders.create(actor,CreateClosingFolderCommand(cmd.name,cmd.start,cmd.end,cmd.externalRef))
    val result=PeriodLink(source.id,target.id,actor.actorUserId,OffsetDateTime.now(ZoneOffset.UTC),cmd)
    successors.append(actor.tenantId,result)
    events.publishEvent(NextPeriodCreated(actor.tenantId,source.id,target.id))
    audit.append(AppendAuditEventCommand(actor.tenantId,actor.actorUserId,actor.actorSubject,actor.effectiveRoles,
      correlation.currentCorrelationContext(),"closing.successor.created","CLOSING_FOLDER",target.id.toString(),
      mapOf("closingFolderId" to target.id.toString(),"previousFolderId" to source.id.toString())))
    return result
  }
  private fun conflict():Nothing=throw ResponseStatusException(HttpStatus.CONFLICT,"Le dossier ou la période a changé.")
}
