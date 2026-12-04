package ch.qamwaq.ritomer.closing.application

import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.shared.application.*
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.context.annotation.Profile
import org.springframework.stereotype.Service

@Service
@Profile("local")
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(name=["ritomer.activity.enabled"],havingValue="true")
class ClosingActivityService(private val folders:ClosingFolderService,private val activity:ClosingActivityReadAccess) {
  fun list(actor:TenantAccessContext,folder:UUID,before:OffsetDateTime?,beforeId:UUID?,kind:String?,objectId:UUID?,limit:Int,family:ch.qamwaq.ritomer.shared.application.ActivityFamily?=null):List<ClosingActivity> {
    folders.get(actor,folder)
    if((before==null)!=(beforeId==null) || (kind==null)!=(objectId==null) || limit !in 1..100 ||
      (kind!=null && !kind.matches(Regex("[A-Z_]{2,40}")))) throw ClosingFolderBadRequestException("Filtre ou pagination invalide.")
    return activity.list(actor.tenantId,folder,before,beforeId,kind,objectId?.toString(),limit,family)
  }
}
