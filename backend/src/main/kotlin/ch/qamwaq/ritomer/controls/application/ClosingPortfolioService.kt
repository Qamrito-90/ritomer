package ch.qamwaq.ritomer.controls.application

import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.shared.application.*
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.context.annotation.Profile
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.*
import org.springframework.web.server.ResponseStatusException

data class PortfolioSummary(val folder:PortfolioFolder,val blockerCount:Int,val nextAction:String?,val latestActivityAt:OffsetDateTime?)
@Service
@Profile("local")
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(name=["ritomer.portfolio.enabled"],havingValue="true")
class ClosingPortfolioService(private val folders:ClosingFolderPortfolioAccess,private val controls:ControlsService,private val activity:ClosingActivityReadAccess) {
  @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
  fun read(actor:TenantAccessContext,ids:List<UUID>):List<PortfolioSummary> {
    if(ids.size !in 1..25 || ids.distinct().size!=ids.size)throw ResponseStatusException(HttpStatus.BAD_REQUEST,"Sélectionnez 1 à 25 dossiers distincts.")
    return ids.map { id ->
      val folder=folders.read(actor,id)
      val checks=controls.getControls(actor,id)
      val last=activity.list(actor.tenantId,id,null,null,null,null,1).firstOrNull()
      PortfolioSummary(folder,checks.controls.count { it.status==ControlStatus.FAIL },checks.nextAction?.takeIf { it.actionable }?.code?.name,last?.at)
    }
  }
}
