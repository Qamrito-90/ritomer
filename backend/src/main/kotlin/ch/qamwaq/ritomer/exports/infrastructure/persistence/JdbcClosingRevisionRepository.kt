package ch.qamwaq.ritomer.exports.infrastructure.persistence

import ch.qamwaq.ritomer.exports.domain.ClosingRevision
import ch.qamwaq.ritomer.exports.application.ClosingRevisionRepository
import ch.qamwaq.ritomer.exports.infrastructure.local.LocalClosingReview
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@LocalClosingReview
class JdbcClosingRevisionRepository(private val jdbc:JdbcClient):ClosingRevisionRepository {
  override fun history(tenant:UUID,folder:UUID):List<ClosingRevision> =
    jdbc.sql("""select r.*,array(select p.pack_id from closing_revision_pack p where
      (p.tenant_id,p.closing_folder_id,p.revision_no)=(r.tenant_id,r.closing_folder_id,r.revision_no) order by p.pack_id) as packs
      from closing_folder_revision r where tenant_id=:t and closing_folder_id=:f order by revision_no""")
      .param("t",tenant).param("f",folder).query { rs,_ -> ClosingRevision(rs.getInt("revision_no"),rs.getObject("command_id",UUID::class.java),
        rs.getObject("reference_pack",UUID::class.java),rs.getObject("actor_id",UUID::class.java),rs.getObject("opened_at",OffsetDateTime::class.java),
        rs.getString("reason"),rs.getObject("archived_at",OffsetDateTime::class.java),rs.getObject("archived_by",UUID::class.java),
        (rs.getArray("packs").array as Array<*>).map { UUID.fromString(it.toString()) })
      }.list()
  override fun append(tenant:UUID,folder:UUID,revision:ClosingRevision) {
    jdbc.sql("""insert into closing_folder_revision(tenant_id,closing_folder_id,revision_no,command_id,reference_pack,
      actor_id,opened_at,reason,archived_at,archived_by) values(:t,:f,:n,:cmd,:pack,:actor,:at,:reason,:archive,:archiver)""")
      .param("t",tenant).param("f",folder).param("n",revision.number).param("cmd",revision.commandId)
      .param("pack",revision.referencePack).param("actor",revision.actorId).param("at",revision.openedAt).param("reason",revision.reason)
      .param("archive",revision.priorArchiveAt,java.sql.Types.TIMESTAMP_WITH_TIMEZONE).param("archiver",revision.priorArchiveActor,java.sql.Types.OTHER).update()
  }
  override fun linkPack(tenant:UUID,folder:UUID,pack:UUID) {
    jdbc.sql("""insert into closing_revision_pack(tenant_id,closing_folder_id,revision_no,pack_id)
      select tenant_id,closing_folder_id,revision_no,:pack from closing_folder_revision
      where tenant_id=:t and closing_folder_id=:f order by revision_no desc limit 1""")
      .param("t",tenant).param("f",folder).param("pack",pack).update()
  }
}
