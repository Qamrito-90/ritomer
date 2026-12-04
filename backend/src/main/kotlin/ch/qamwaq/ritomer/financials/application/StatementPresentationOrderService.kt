package ch.qamwaq.ritomer.financials.application
import ch.qamwaq.ritomer.financials.domain.*
import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.mapping.access.FinancialStatementStructureAccess
import ch.qamwaq.ritomer.shared.application.*
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.http.HttpStatus
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException

@Target(AnnotationTarget.CLASS)
@Retention(AnnotationRetention.RUNTIME)
@Profile("local")
@ConditionalOnProperty(name=["ritomer.journal.enabled","ritomer.presentation-order.enabled"],havingValue="true")
annotation class LocalPresentationOrder

@Service
@LocalPresentationOrder
class StatementPresentationOrderService(private val folders:ClosingFolderAccess,private val structure:FinancialStatementStructureAccess,
  private val repository:StatementPresentationOrderRepository,private val audit:AuditTrail,private val correlation:AuditCorrelationContextProvider) {
  @Transactional
  fun save(actor:TenantAccessContext,folder:UUID,cmd:OrderCommand):StatementOrder {
    if(actor.effectiveRoles.none { it in setOf("ACCOUNTANT","MANAGER","ADMIN") })throw AccessDeniedException("Présentation en lecture seule.")
    if(folders.lockRequired(actor.tenantId,folder).status==ClosingFolderAccessStatus.ARCHIVED)conflict()
    val view=structure.getStructuredProjection(actor.tenantId,folder)
    val entries=view.mappedEntries.filter { it.summaryBucketCode==cmd.parent }
    val members=entries.map { if(it.usesLegacyBucketFallback)it.summaryBucketCode+".LEGACY_BUCKET_FALLBACK" else it.sectionCode }.toSet()
    val previous=repository.read(actor.tenantId,folder).find { it.parent==cmd.parent }
    if(cmd.codes.size<2 || cmd.codes.size!=members.size || cmd.codes.toSet()!=members || cmd.expectedRevision!=(previous?.revision?:0) ||
      cmd.importVersion!=view.latestImportVersion || cmd.taxonomyVersion!=view.taxonomyVersion)conflict()
    if(previous?.codes==cmd.codes && previous.taxonomyVersion==cmd.taxonomyVersion)return previous
    val saved=StatementOrder(cmd.parent,cmd.expectedRevision+1,cmd.taxonomyVersion,cmd.codes)
    repository.save(actor.tenantId,folder,actor.actorUserId,saved)
    audit.append(AppendAuditEventCommand(actor.tenantId,actor.actorUserId,actor.actorSubject,actor.effectiveRoles,correlation.currentCorrelationContext(),
      "statement.presentation.ordered","CLOSING_FOLDER",folder.toString(),mapOf("closingFolderId" to folder.toString(),"parent" to cmd.parent,"revision" to saved.revision)))
    return saved
  }
  private fun conflict():Nothing=throw ResponseStatusException(HttpStatus.CONFLICT,"La fratrie ou l’ordre de présentation a changé.")
}
