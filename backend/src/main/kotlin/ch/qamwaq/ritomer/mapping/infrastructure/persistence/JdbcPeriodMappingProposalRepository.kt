package ch.qamwaq.ritomer.mapping.infrastructure.persistence

import ch.qamwaq.ritomer.mapping.application.*
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository

@Repository
@LocalPeriodProposals
class JdbcPeriodMappingProposalRepository(private val jdbc: JdbcTemplate): PeriodProposalRepository {
  override fun source(tenant: UUID,target: UUID): UUID? = jdbc.query(
    "select source_id from closing_folder_successor where tenant_id=? and target_id=?",
    { rs,_ -> rs.getObject(1,UUID::class.java) },tenant,target).singleOrNull()

  override fun assignments(tenant: UUID,target: UUID): List<PriorAssignment> = jdbc.query(
    """select account_code,target_code,source_import_version,source_taxonomy_version from period_mapping_proposal
       where tenant_id=? and target_id=? order by account_code""",
    { rs,_ -> PriorAssignment(rs.getString(1),rs.getString(2),rs.getInt(3),rs.getInt(4)) },tenant,target)

  override fun save(tenant: UUID,target: UUID,assignments: List<PriorAssignment>) {
    if(assignments.isEmpty()) return
    jdbc.batchUpdate("""insert into period_mapping_proposal(tenant_id,target_id,account_code,target_code,source_import_version,source_taxonomy_version)
      values(?,?,?,?,?,?)""", assignments,500) { ps,row ->
      ps.setObject(1,tenant)
      ps.setObject(2,target)
      ps.setString(3,row.accountCode)
      ps.setString(4,row.targetCode)
      ps.setInt(5,row.sourceImportVersion)
      ps.setInt(6,row.sourceTaxonomyVersion)
    }
  }
}
