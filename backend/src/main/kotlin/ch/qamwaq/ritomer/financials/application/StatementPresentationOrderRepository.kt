package ch.qamwaq.ritomer.financials.application
import ch.qamwaq.ritomer.financials.domain.StatementOrder
import java.util.UUID
interface StatementPresentationOrderRepository {
  fun read(tenant:UUID,folder:UUID):List<StatementOrder>
  fun save(tenant:UUID,folder:UUID,actor:UUID,order:StatementOrder)
}
