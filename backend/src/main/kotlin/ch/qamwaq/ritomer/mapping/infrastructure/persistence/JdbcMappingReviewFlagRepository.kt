package ch.qamwaq.ritomer.mapping.infrastructure.persistence

import ch.qamwaq.ritomer.mapping.domain.MappingReviewFlag
import ch.qamwaq.ritomer.mapping.application.MappingReviewFlagRepository
import ch.qamwaq.ritomer.mapping.infrastructure.local.LocalMappingReviewFlags
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.stereotype.Repository

@Repository
@LocalMappingReviewFlags
class JdbcMappingReviewFlagRepository(private val jdbc:JdbcTemplate):MappingReviewFlagRepository {
  private val row=RowMapper<MappingReviewFlag>{r,_->MappingReviewFlag(r.getObject("command_id",UUID::class.java),r.getString("account_code"),
    r.getInt("import_version"),r.getInt("revision"),r.getBoolean("opened"),r.getString("reason"),r.getObject("actor_id",UUID::class.java),
    r.getObject("saved_at",OffsetDateTime::class.java))}
  override fun latest(tenant:UUID,folder:UUID,version:Int)=jdbc.query("""select distinct on(account_code) * from mapping_review_flag
    where tenant_id=? and closing_folder_id=? and import_version=? order by account_code,revision desc""",row,tenant,folder,version)
  override fun byCommand(tenant:UUID,folder:UUID,command:UUID)=jdbc.query(
    "select * from mapping_review_flag where tenant_id=? and closing_folder_id=? and command_id=?",row,tenant,folder,command).singleOrNull()
  override fun append(tenant:UUID,folder:UUID,flag:MappingReviewFlag) {
    jdbc.update("""insert into mapping_review_flag(tenant_id,closing_folder_id,import_version,account_code,revision,command_id,actor_id,opened,reason,saved_at)
      values(?,?,?,?,?,?,?,?,?,?)""",tenant,folder,flag.importVersion,flag.accountCode,flag.revision,flag.commandId,flag.actorId,flag.opened,flag.reason,flag.savedAt)
  }
}
