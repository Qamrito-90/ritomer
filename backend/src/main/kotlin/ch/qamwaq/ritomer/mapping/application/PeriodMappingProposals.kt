package ch.qamwaq.ritomer.mapping.application

import ch.qamwaq.ritomer.closing.access.NextPeriodCreated
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.mapping.access.ManualMappingAccess
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.context.event.EventListener
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional

@Target(AnnotationTarget.CLASS)
@Retention(AnnotationRetention.RUNTIME)
@Profile("local")
@ConditionalOnProperty(name=["ritomer.journal.enabled","ritomer.successor.enabled"],havingValue="true")
annotation class LocalPeriodProposals

data class PriorAssignment(val accountCode: String, val targetCode: String, val sourceImportVersion: Int, val sourceTaxonomyVersion: Int)
data class PriorProposal(val prior: PriorAssignment, val expectedTarget: String?, val selectable: Boolean, val deprecated: Boolean)
data class PeriodProposals(val folder: UUID, val source: UUID?, val importVersion: Int?, val taxonomyVersion: Int, val proposals: List<PriorProposal>)
interface PeriodProposalRepository {
  fun save(tenant: UUID, target: UUID, assignments: List<PriorAssignment>)
  fun source(tenant: UUID, target: UUID): UUID?
  fun assignments(tenant: UUID, target: UUID): List<PriorAssignment>
}

@Service
@LocalPeriodProposals
class PeriodMappingProposals(private val repository: PeriodProposalRepository, private val mapping: ManualMappingAccess,
  private val service: ManualMappingService, private val catalog: ManualMappingTargetCatalog) {
  @EventListener
  @Transactional(propagation=Propagation.MANDATORY)
  fun capture(event: NextPeriodCreated) {
    val projection = mapping.getCurrentProjection(event.tenantId,event.sourceId)
    val version = projection.latestImportVersion ?: return
    repository.save(event.tenantId,event.targetId,projection.mappings.map {
      PriorAssignment(it.accountCode,it.targetCode,version,catalog.taxonomyVersion())
    })
  }

  @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
  fun read(actor: TenantAccessContext, folder: UUID): PeriodProposals {
    val current = service.getProjection(actor,folder)
    val source = repository.source(actor.tenantId,folder)
    val visible = current.lines.mapTo(hashSetOf()) { it.accountCode }
    val assigned = current.mappings.associate { it.accountCode to it.targetCode }
    val proposals = if(source==null || current.latestImportVersion==null) emptyList() else
      repository.assignments(actor.tenantId,folder).filter { it.accountCode in visible }.map {
        val target = catalog.findByCode(it.targetCode)
        PriorProposal(it,assigned[it.accountCode],target?.selectable==true,target?.deprecated==true)
      }
    return PeriodProposals(folder,source,current.latestImportVersion,current.taxonomyVersion,proposals)
  }
}
