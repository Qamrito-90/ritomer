package ch.qamwaq.ritomer.exports.api

import ch.qamwaq.ritomer.exports.application.ClosingRevisionService
import ch.qamwaq.ritomer.exports.infrastructure.local.LocalClosingReview
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import java.util.UUID
import org.springframework.web.bind.annotation.*

@RestController
@LocalClosingReview
@RequestMapping("/api/closing-folders/{folder}/revisions")
class ClosingRevisionController(private val service:ClosingRevisionService,private val actors:TenantAccessResolver) : ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor {
  override val workspaceCapability = "CLOSING_REVISION"
  @GetMapping
  fun history(@PathVariable folder:UUID)=service.history(actors.resolveRequiredTenantAccess(),folder)
  @PostMapping
  fun open(@PathVariable folder:UUID,@RequestBody command:OpenRevisionCommand)=
    service.open(actors.resolveRequiredTenantAccess(),folder,command.commandId,command.referencePack,command.expectedRevision,command.reason)
}
data class OpenRevisionCommand(val commandId:UUID,val referencePack:UUID,val expectedRevision:Int,val reason:String)
