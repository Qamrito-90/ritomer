package ch.qamwaq.ritomer.closing.application
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID

data class SuccessorCommand(val commandId:UUID,val sourceUpdatedAt:OffsetDateTime,val name:String,val externalRef:String?,
  val start:LocalDate,val end:LocalDate)
data class PeriodLink(val source:UUID,val target:UUID,val actor:UUID,val createdAt:OffsetDateTime,val intent:SuccessorCommand)
interface ClosingFolderSuccessorRepository {
  fun links(tenant:UUID,folder:UUID):List<PeriodLink>
  fun append(tenant:UUID,link:PeriodLink)
}
