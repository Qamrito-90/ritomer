package ch.qamwaq.ritomer.mapping.application

import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.mapping.access.ManualMappingAccess
import ch.qamwaq.ritomer.mapping.domain.*
import ch.qamwaq.ritomer.mapping.infrastructure.local.LocalMappingReviewFlags
import ch.qamwaq.ritomer.shared.application.*
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

data class MappingFlags(val folder:UUID,val importVersion:Int?,val flags:List<MappingReviewFlag>)

@Service
@LocalMappingReviewFlags
class MappingReviewFlagService(private val folders:ClosingFolderAccess,private val mapping:ManualMappingAccess,
  private val flags:MappingReviewFlagRepository,private val audit:AuditTrail,private val correlation:AuditCorrelationContextProvider) {
  private val writers=setOf("ACCOUNTANT","MANAGER","ADMIN")
  fun read(actor:TenantAccessContext,folder:UUID):MappingFlags {
    if(actor.effectiveRoles.none { it in writers || it=="REVIEWER" }) throw AccessDeniedException("Lecture refusée.")
    folders.getRequired(actor.tenantId,folder)
    val version=mapping.getCurrentProjection(actor.tenantId,folder).latestImportVersion
    return MappingFlags(folder,version,version?.let { flags.latest(actor.tenantId,folder,it) }.orEmpty())
  }
  @Transactional
  fun decide(actor:TenantAccessContext,folder:UUID,cmd:FlagCommand):MappingReviewFlag {
    if(actor.effectiveRoles.none { it in writers }) throw AccessDeniedException("Signalement refusé.")
    val source=folders.lockRequired(actor.tenantId,folder)
    val reason=cmd.reason.trim()
    if(reason.length !in 1..500)throw ManualMappingBadRequestException("Précisez un motif de 1 à 500 caractères.")
    flags.byCommand(actor.tenantId,folder,cmd.commandId)?.let { existing ->
      if(existing.actorId!=actor.actorUserId || existing.accountCode!=cmd.accountCode || existing.importVersion!=cmd.importVersion ||
        existing.opened!=cmd.opened || existing.reason!=reason || existing.revision!=cmd.expectedRevision+1) conflict()
      return existing
    }
    val current=mapping.getCurrentProjection(actor.tenantId,folder)
    if(source.status==ClosingFolderAccessStatus.ARCHIVED || current.latestImportVersion!=cmd.importVersion || current.lines.none { it.accountCode==cmd.accountCode }) conflict()
    val last=flags.latest(actor.tenantId,folder,cmd.importVersion).find { it.accountCode==cmd.accountCode }
    if((last?.revision?:0)!=cmd.expectedRevision || (last?.opened?:false)==cmd.opened) conflict()
    val result=MappingReviewFlag(cmd.commandId,cmd.accountCode,cmd.importVersion,cmd.expectedRevision+1,cmd.opened,reason,actor.actorUserId,OffsetDateTime.now(ZoneOffset.UTC))
    flags.append(actor.tenantId,folder,result)
    audit.append(AppendAuditEventCommand(actor.tenantId,actor.actorUserId,actor.actorSubject,actor.effectiveRoles,correlation.currentCorrelationContext(),
      if(cmd.opened)"mapping.flag.opened" else "mapping.flag.resolved","MAPPING_REVIEW_FLAG",cmd.commandId.toString(),
      mapOf("closingFolderId" to folder.toString(),"accountCode" to cmd.accountCode,"importVersion" to cmd.importVersion,"revision" to result.revision)))
    return result
  }
  private fun conflict():Nothing=throw ManualMappingConflictException("Le signalement ou la balance a changé.")
}
