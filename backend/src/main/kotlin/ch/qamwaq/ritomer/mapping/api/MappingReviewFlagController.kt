package ch.qamwaq.ritomer.mapping.api

import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.application.MappingReviewFlagService
import ch.qamwaq.ritomer.mapping.domain.FlagCommand
import ch.qamwaq.ritomer.mapping.infrastructure.local.LocalMappingReviewFlags
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import java.util.UUID
import org.springframework.web.bind.annotation.*

@RestController
@LocalMappingReviewFlags
@RequestMapping("/api/closing-folders/{folder}/mapping-review-flags")
class MappingReviewFlagController(private val actors:TenantAccessResolver,private val service:MappingReviewFlagService):WorkspaceCapabilityContributor {
  override val workspaceCapability="MAPPING_REVIEW_FLAGS"
  @GetMapping fun read(@PathVariable folder:UUID)=service.read(actors.resolveRequiredTenantAccess(),folder)
  @PostMapping fun decide(@PathVariable folder:UUID,@RequestBody cmd:FlagCommand)=service.decide(actors.resolveRequiredTenantAccess(),folder,cmd)
}
