package ch.qamwaq.ritomer.closing.infrastructure.persistence
import ch.qamwaq.ritomer.closing.application.*
import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.closing.infrastructure.local.LocalClosingSuccessor
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@LocalClosingSuccessor
class JdbcClosingFolderSuccessorRepository(private val jdbc:JdbcClient):ClosingFolderSuccessorRepository,ClosingPeriodComparisonAccess {
  override fun periods(tenant:UUID,folder:UUID)=jdbc.sql("""select n.id,n.period_start_on,n.period_end_on,p.id as prior_id,
    p.period_start_on as prior_start,p.period_end_on as prior_end from closing_folder n
    left join closing_folder_successor link on link.tenant_id=n.tenant_id and link.target_id=n.id
    left join closing_folder p on p.tenant_id=link.tenant_id and p.id=link.source_id where n.tenant_id=:t and n.id=:f""").param("t",tenant).param("f",folder)
    .query { r,_->ComparisonPeriods(PeriodIdentity(folder,r.getObject("period_start_on",LocalDate::class.java),r.getObject("period_end_on",LocalDate::class.java)),
      r.getObject("prior_id",UUID::class.java)?.let { PeriodIdentity(it,r.getObject("prior_start",LocalDate::class.java),r.getObject("prior_end",LocalDate::class.java)) }) }.single()
  override fun links(tenant:UUID,folder:UUID)=jdbc.sql("""select * from closing_folder_successor where tenant_id=:t
    and (source_id=:f or target_id=:f) order by target_start,target_id""").param("t",tenant).param("f",folder)
    .query { rs,_ -> PeriodLink(rs.getObject("source_id",UUID::class.java),rs.getObject("target_id",UUID::class.java),
      rs.getObject("actor_id",UUID::class.java),rs.getObject("created_at",OffsetDateTime::class.java),
      SuccessorCommand(rs.getObject("command_id",UUID::class.java),rs.getObject("source_updated_at",OffsetDateTime::class.java),
        rs.getString("target_name"),rs.getString("target_reference"),rs.getObject("target_start",LocalDate::class.java),rs.getObject("target_end",LocalDate::class.java))) }.list()
  override fun append(tenant:UUID,link:PeriodLink) {
    val intent=link.intent
    jdbc.sql("""insert into closing_folder_successor(tenant_id,source_id,target_id,command_id,source_updated_at,target_start,
      target_end,target_name,target_reference,actor_id,created_at) values(:t,:s,:d,:cmd,:stamp,:start,:end,:name,:ref,:a,:at)""")
      .param("t",tenant).param("s",link.source).param("d",link.target).param("cmd",intent.commandId).param("stamp",intent.sourceUpdatedAt)
      .param("start",intent.start).param("end",intent.end).param("name",intent.name).param("ref",intent.externalRef,java.sql.Types.VARCHAR)
      .param("a",link.actor).param("at",link.createdAt).update()
  }
}
