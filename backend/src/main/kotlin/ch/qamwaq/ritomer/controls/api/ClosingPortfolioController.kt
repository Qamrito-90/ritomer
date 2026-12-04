package ch.qamwaq.ritomer.controls.api

import ch.qamwaq.ritomer.controls.application.ClosingPortfolioService
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.web.bind.annotation.*

@RestController
@Profile("local")
@ConditionalOnProperty(name=["ritomer.portfolio.enabled"],havingValue="true")
@RequestMapping("/api/closing-portfolio")
class ClosingPortfolioController(private val actors:TenantAccessResolver,private val service:ClosingPortfolioService):WorkspaceCapabilityContributor {
  override val workspaceCapability="CLOSING_PORTFOLIO"
  @GetMapping fun read(@RequestParam ids:List<UUID>)=service.read(actors.resolveRequiredTenantAccess(),ids)
}
