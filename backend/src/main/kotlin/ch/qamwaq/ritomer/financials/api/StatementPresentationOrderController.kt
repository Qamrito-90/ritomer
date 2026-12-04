package ch.qamwaq.ritomer.financials.api
import ch.qamwaq.ritomer.financials.domain.OrderCommand
import ch.qamwaq.ritomer.financials.application.*
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import java.util.UUID
import org.springframework.web.bind.annotation.*
@RestController
@LocalPresentationOrder
@RequestMapping("/api/closing-folders/{folder}/presentation-order")
class StatementPresentationOrderController(private val actors:TenantAccessResolver,private val service:StatementPresentationOrderService):WorkspaceCapabilityContributor {
  override val workspaceCapability="STATEMENT_PRESENTATION_ORDER"
  @PutMapping fun save(@PathVariable folder:UUID,@RequestBody cmd:OrderCommand)=service.save(actors.resolveRequiredTenantAccess(),folder,cmd)
}
