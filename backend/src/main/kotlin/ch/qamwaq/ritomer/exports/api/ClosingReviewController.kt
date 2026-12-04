package ch.qamwaq.ritomer.exports.api

import ch.qamwaq.ritomer.exports.application.ClosingReviewService
import ch.qamwaq.ritomer.exports.infrastructure.local.LocalClosingReview
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.exports.domain.ReviewConclusion
import java.util.UUID
import org.springframework.web.bind.annotation.*

@RestController
@LocalClosingReview
@RequestMapping("/api/closing-folders/{folder}/review")
class ClosingReviewController(private val service:ClosingReviewService,private val actors:TenantAccessResolver) : ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor {
  override val workspaceCapability = "CLOSING_REVIEW"
  @GetMapping
  fun read(@PathVariable folder:UUID)=service.read(actors.resolveRequiredTenantAccess(),folder).let { state ->
    state.copy(history = state.history.map { it.publicView() })
  }
  @PostMapping("/corrections")
  fun resolve(@PathVariable folder:UUID,@RequestBody cmd:ch.qamwaq.ritomer.exports.domain.ResolveCorrection)=service.resolve(actors.resolveRequiredTenantAccess(),folder,cmd)
  @PostMapping
  fun conclude(@PathVariable folder:UUID,@RequestBody command:ConclusionCommand)=
    service.conclude(actors.resolveRequiredTenantAccess(),folder,command.commandId,command.basisHash).publicView()
}
data class ConclusionCommand(val commandId:UUID,val basisHash:String)

private fun ReviewConclusion.publicView() = copy(objects = objects.filterKeys { !it.startsWith("dependency-v2/") })
