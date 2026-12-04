package ch.qamwaq.ritomer.closing.access

import ch.qamwaq.ritomer.closing.application.ClosingFolderService
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import java.time.LocalDate
import java.util.UUID
import org.springframework.stereotype.Service

data class PortfolioFolder(val id:UUID,val name:String,val externalRef:String?,val start:LocalDate,val end:LocalDate,val status:String)
fun interface ClosingFolderPortfolioAccess { fun read(actor:TenantAccessContext,id:UUID):PortfolioFolder }
@Service
class ServiceClosingFolderPortfolioAccess(private val folders:ClosingFolderService):ClosingFolderPortfolioAccess {
  override fun read(actor:TenantAccessContext,id:UUID)=folders.get(actor,id).let {
    PortfolioFolder(it.id,it.name,it.externalRef,it.periodStartOn,it.periodEndOn,it.status.name)
  }
}
