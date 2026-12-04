package ch.qamwaq.ritomer.imports.infrastructure.persistence
import ch.qamwaq.ritomer.imports.application.ImportMonetaryUnitRepository
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
@Repository
@Profile("local")
@ConditionalOnProperty(name=["ritomer.journal.enabled","ritomer.comparison.enabled"],havingValue="true")
class JdbcImportMonetaryUnitRepository(private val jdbc:JdbcTemplate):ImportMonetaryUnitRepository,WorkspaceCapabilityContributor {
  override val workspaceCapability="IMPORT_MONETARY_UNIT"
  override fun read(tenant:UUID,folder:UUID,version:Int)=jdbc.query("select currency from balance_import_monetary_unit where tenant_id=? and closing_folder_id=? and import_version=?",
    { r,_->r.getString(1) },tenant,folder,version).singleOrNull()
  override fun versions(tenant:UUID,folder:UUID) = jdbc.query("select import_version,currency from balance_import_monetary_unit where tenant_id=? and closing_folder_id=?",
    {rs,_->rs.getInt(1) to rs.getString(2)},tenant,folder).toMap()
  override fun save(tenant:UUID,folder:UUID,version:Int,currency:String,actor:UUID) {
    jdbc.update("insert into balance_import_monetary_unit(tenant_id,closing_folder_id,import_version,currency,declared_by) values(?,?,?,?,?)",tenant,folder,version,currency,actor)
  }
}
