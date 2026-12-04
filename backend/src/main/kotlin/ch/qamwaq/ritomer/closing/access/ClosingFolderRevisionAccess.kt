package ch.qamwaq.ritomer.closing.access

import ch.qamwaq.ritomer.closing.application.ClosingFolderRepository
import ch.qamwaq.ritomer.closing.application.ClosingFolderNotFoundException
import ch.qamwaq.ritomer.closing.domain.ClosingFolderStatus
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

data class PriorArchive(val at:OffsetDateTime?,val actorId:UUID?)
fun interface ClosingFolderRevisionAccess {
  fun openCorrection(actor:TenantAccessContext,folder:UUID):PriorArchive
}
@Service
class ServiceClosingFolderRevisionAccess(private val folders:ClosingFolderRepository):ClosingFolderRevisionAccess {
  @Transactional
  override fun openCorrection(actor:TenantAccessContext,folder:UUID):PriorArchive {
    if(actor.effectiveRoles.none { it=="MANAGER" || it=="ADMIN" }) throw AccessDeniedException("Réouverture refusée.")
    val current=folders.lockForUpdate(folder,actor.tenantId) ?: throw ClosingFolderNotFoundException(folder)
    if(current.status==ClosingFolderStatus.ARCHIVED) folders.update(current.copy(status=ClosingFolderStatus.DRAFT,
      archivedAt=null,archivedByUserId=null,updatedAt=OffsetDateTime.now(ZoneOffset.UTC)))
    return PriorArchive(current.archivedAt,current.archivedByUserId)
  }
}
