package ch.qamwaq.ritomer.closing.api
import ch.qamwaq.ritomer.closing.application.*
import ch.qamwaq.ritomer.closing.infrastructure.local.LocalClosingSuccessor
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import java.util.UUID
import org.springframework.web.bind.annotation.*

@RestController
@LocalClosingSuccessor
@RequestMapping("/api/closing-folders/{folder}/successor")
class ClosingFolderSuccessorController(private val service:ClosingFolderSuccessorService,private val actors:TenantAccessResolver):WorkspaceCapabilityContributor {
  override val workspaceCapability="CLOSING_SUCCESSOR"
  @GetMapping fun preview(@PathVariable folder:UUID)=service.preview(actors.resolveRequiredTenantAccess(),folder)
  @PostMapping fun create(@PathVariable folder:UUID,@RequestBody intent:SuccessorCommand)=service.create(actors.resolveRequiredTenantAccess(),folder,intent)
}
