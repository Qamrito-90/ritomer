package ch.qamwaq.ritomer.financials.infrastructure.persistence
import ch.qamwaq.ritomer.financials.domain.StatementOrder
import ch.qamwaq.ritomer.financials.application.*
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository
@Repository
@LocalPresentationOrder
class JdbcStatementPresentationOrderRepository(private val jdbc:JdbcTemplate,private val json:ObjectMapper):StatementPresentationOrderRepository {
  override fun read(tenant:UUID,folder:UUID)=jdbc.query("select * from statement_presentation_order where tenant_id=? and closing_folder_id=? order by parent_code",
    {r,_->StatementOrder(r.getString("parent_code"),r.getInt("revision"),r.getInt("taxonomy_version"),json.readValue<List<String>>(r.getString("order_codes")))},tenant,folder)
  override fun save(tenant:UUID,folder:UUID,actor:UUID,order:StatementOrder) {
    jdbc.update("""insert into statement_presentation_order(tenant_id,closing_folder_id,parent_code,revision,taxonomy_version,order_codes,actor_id)
      values(?,?,?,?,?,cast(? as jsonb),?) on conflict(tenant_id,closing_folder_id,parent_code) do update set
      revision=excluded.revision,taxonomy_version=excluded.taxonomy_version,order_codes=excluded.order_codes,actor_id=excluded.actor_id""",
      tenant,folder,order.parent,order.revision,order.taxonomyVersion,json.writeValueAsString(order.codes),actor)
  }
}
