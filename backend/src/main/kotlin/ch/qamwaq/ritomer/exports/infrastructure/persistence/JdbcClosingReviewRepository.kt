package ch.qamwaq.ritomer.exports.infrastructure.persistence

import ch.qamwaq.ritomer.exports.application.ClosingReviewRepository
import ch.qamwaq.ritomer.exports.domain.*
import ch.qamwaq.ritomer.exports.infrastructure.local.LocalClosingReview
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@LocalClosingReview
class JdbcClosingReviewRepository(private val jdbc:JdbcClient,private val json:ObjectMapper):ClosingReviewRepository {
  override fun history(tenant:UUID,folder:UUID)=jdbc.sql("""
    select command_id,actor_id,saved_at,basis_hash,object_hashes from closing_review_conclusion
    where tenant_id=:tenant and closing_folder_id=:folder order by saved_at,command_id
  """).param("tenant",tenant).param("folder",folder).query { rs,_ ->
    ReviewConclusion(rs.getObject("command_id",UUID::class.java),rs.getObject("actor_id",UUID::class.java),
      rs.getObject("saved_at",OffsetDateTime::class.java),rs.getString("basis_hash"),json.readValue<Map<String,String>>(rs.getString("object_hashes")))
  }.list()
  override fun resolutions(tenant:UUID,folder:UUID)=jdbc.sql("select * from historical_correction_resolution where tenant_id=:t and closing_folder_id=:f order by saved_at,command_id")
    .param("t",tenant).param("f",folder).query { r,_ -> CorrectionResolution(ResolveCorrection(r.getObject("command_id",UUID::class.java),r.getString("request_id"),
      r.getObject("target_paper",UUID::class.java),r.getString("basis_hash"),r.getString("reason")),r.getObject("source_paper",UUID::class.java),
      r.getString("target_basis"),r.getObject("actor_id",UUID::class.java),r.getObject("saved_at",OffsetDateTime::class.java)) }.list()
  override fun resolve(tenant:UUID,folder:UUID,resolution:CorrectionResolution) {
    val cmd=resolution.command
    jdbc.sql("""insert into historical_correction_resolution(tenant_id,closing_folder_id,command_id,request_id,source_paper,target_paper,target_basis,basis_hash,reason,actor_id,saved_at)
      values(:t,:f,:id,:req,:source,:target,:basis,:expected,:reason,:actor,:at)""").param("t",tenant).param("f",folder).param("id",cmd.commandId)
      .param("req",cmd.requestId).param("source",resolution.sourcePaper).param("target",cmd.targetPaper).param("basis",resolution.targetBasis)
      .param("expected",cmd.basisHash).param("reason",cmd.reason).param("actor",resolution.actor).param("at",resolution.at).update()
  }
  override fun append(tenant:UUID,folder:UUID,entry:ReviewConclusion) {
    jdbc.sql("""insert into closing_review_conclusion(tenant_id,closing_folder_id,command_id,actor_id,saved_at,basis_hash,object_hashes)
      values(:t,:f,:id,:actor,:at,:hash,cast(:objects as jsonb))""").param("t",tenant).param("f",folder)
      .param("id",entry.commandId).param("actor",entry.actorId).param("at",entry.savedAt).param("hash",entry.basisHash)
      .param("objects",json.writeValueAsString(entry.objects)).update()
  }
}
