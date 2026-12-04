package ch.qamwaq.ritomer.closing.api

import ch.qamwaq.ritomer.closing.application.ClosingActivityService
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.web.bind.annotation.*

@RestController
@Profile("local")
@ConditionalOnProperty(name=["ritomer.activity.enabled"],havingValue="true")
@RequestMapping("/api/closing-folders/{folder}/activity")
class ClosingActivityController(private val service:ClosingActivityService,private val actors:TenantAccessResolver):WorkspaceCapabilityContributor {
  override val workspaceCapability="CLOSING_ACTIVITY"
  @GetMapping
  fun read(@PathVariable folder:UUID,@RequestParam(required=false) before:OffsetDateTime?,@RequestParam(required=false) beforeId:UUID?,
    @RequestParam(required=false) kind:String?,@RequestParam(required=false) objectId:UUID?,@RequestParam(defaultValue="25") limit:Int,
    @RequestParam(required=false) family:ch.qamwaq.ritomer.shared.application.ActivityFamily?)=
    service.list(actors.resolveRequiredTenantAccess(),folder,before,beforeId,kind,objectId,limit,family)
}
