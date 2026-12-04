package ch.qamwaq.ritomer.closing.api

import ch.qamwaq.ritomer.closing.application.WorkspacePreferencesService
import ch.qamwaq.ritomer.closing.domain.WorkspacePreferences
import ch.qamwaq.ritomer.closing.infrastructure.local.LocalWorkspacePreferences
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import org.springframework.web.bind.annotation.*

@RestController
@LocalWorkspacePreferences
@RequestMapping("/api/me/workspace-preferences")
class WorkspacePreferencesController(private val service:WorkspacePreferencesService,private val actors:TenantAccessResolver):WorkspaceCapabilityContributor {
  override val workspaceCapability="WORKSPACE_PREFERENCES"
  @GetMapping fun get()=service.get(actors.resolveRequiredTenantAccess())
  @GetMapping("/{folder}/tree") fun branches(@PathVariable folder:java.util.UUID,@RequestParam view:String)=service.branches(actors.resolveRequiredTenantAccess(),folder,view,null)
  @PutMapping("/{folder}/tree") fun branches(@PathVariable folder:java.util.UUID,@RequestParam view:String,@RequestBody request:ch.qamwaq.ritomer.closing.domain.TreePreference)=service.branches(actors.resolveRequiredTenantAccess(),folder,view,request)
  @PutMapping fun save(@RequestBody request:WorkspacePreferences)=service.save(actors.resolveRequiredTenantAccess(),request)
}
