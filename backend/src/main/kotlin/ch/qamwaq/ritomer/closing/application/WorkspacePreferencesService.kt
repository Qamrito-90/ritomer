package ch.qamwaq.ritomer.closing.application

import ch.qamwaq.ritomer.closing.domain.WorkspacePreferences
import ch.qamwaq.ritomer.closing.infrastructure.local.LocalWorkspacePreferences
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import org.springframework.http.HttpStatus
import org.springframework.security.access.AccessDeniedException

@Service
@LocalWorkspacePreferences
class WorkspacePreferencesService(private val repository:WorkspacePreferencesRepository,private val folders:ClosingFolderService) {
  fun get(actor:TenantAccessContext):WorkspacePreferences {
    requireReader(actor)
    val stored=repository.read(actor.tenantId,actor.actorUserId)?:return WorkspacePreferences()
    if (stored.lastFolder!=null) try { folders.get(actor,stored.lastFolder) } catch (_:ClosingFolderNotFoundException) {
      return stored.copy(lastFolder=null,lastStep="overview")
    }
    return stored
  }

  @Transactional
  fun save(actor:TenantAccessContext,request:WorkspacePreferences):WorkspacePreferences {
    requireReader(actor)
    if(request.revision<0 || request.density !in setOf("compact","comfort") ||
      request.lastStep !in setOf("overview","import","mapping","journal","evidence","previews","controls","export") ||
      (request.lastFolder==null && request.lastStep!="overview")) throw ResponseStatusException(HttpStatus.BAD_REQUEST,"Préférence inconnue.")
    request.lastFolder?.let { folders.get(actor,it) }
    val next=request.copy(revision=Math.addExact(request.revision,1))
    if(!repository.save(actor.tenantId,actor.actorUserId,request.revision,next))
      throw ResponseStatusException(HttpStatus.CONFLICT,"Les préférences ont changé.")
    return next
  }
  fun branches(actor:TenantAccessContext,id:java.util.UUID,view:String,request:ch.qamwaq.ritomer.closing.domain.TreePreference?):ch.qamwaq.ritomer.closing.domain.TreePreference {
    requireReader(actor)
    val folder=folders.get(actor,id)
    val codes=when(view) {
      "balance" -> setOf("BS.ASSET","BS.LIABILITY","BS.EQUITY")
      "income" -> setOf("PL.REVENUE","PL.EXPENSE")
      else -> throw ResponseStatusException(HttpStatus.BAD_REQUEST,"Vue inconnue.")
    }
    if(request==null)return repository.tree(actor.tenantId,actor.actorUserId,folder,view)?:ch.qamwaq.ritomer.closing.domain.TreePreference()
    val selected=request.branches
    if(selected==null || selected.distinct().size!=selected.size || !codes.containsAll(selected) || request.revision<0)
      throw ResponseStatusException(HttpStatus.BAD_REQUEST,"Branches inconnues.")
    if(!repository.saveTree(actor.tenantId,actor.actorUserId,folder,view,request.revision,selected))throw ResponseStatusException(HttpStatus.CONFLICT,"Les branches ouvertes ont changé.")
    return request.copy(revision=request.revision+1)
  }
  private fun requireReader(actor:TenantAccessContext) {
    if(actor.effectiveRoles.none { it in setOf("ACCOUNTANT","REVIEWER","MANAGER","ADMIN") }) throw AccessDeniedException("Accès refusé.")
  }
}
