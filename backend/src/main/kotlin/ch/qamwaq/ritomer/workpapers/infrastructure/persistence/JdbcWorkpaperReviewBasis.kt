package ch.qamwaq.ritomer.workpapers.infrastructure.persistence

import ch.qamwaq.ritomer.workpapers.application.CorrectionRecipient
import ch.qamwaq.ritomer.workpapers.application.WorkpaperBasisRecord
import ch.qamwaq.ritomer.workpapers.application.WorkpaperReviewBasis
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@Profile("local")
@ConditionalOnProperty(name=["ritomer.journal.enabled"], havingValue="true")
class JdbcWorkpaperReviewBasis(private val jdbc: JdbcClient, private val json: ObjectMapper) : WorkpaperReviewBasis {
  override fun lock(tenant: UUID, folder: UUID) {
    jdbc.sql("select id from closing_folder where tenant_id=:tenant and id=:folder for update")
      .param("tenant",tenant).param("folder",folder).query(UUID::class.java).optional()
  }

  override fun submission(tenant: UUID, folder: UUID, paper: UUID) = jdbc.sql("""
    select actor_user_id,id from audit_event
    where tenant_id=:tenant and resource_type='WORKPAPER' and resource_id=:paper
      and metadata->>'closingFolderId'=:folder and (
        (action='WORKPAPER.CREATED' and metadata->>'status'='READY_FOR_REVIEW') or
        (action='WORKPAPER.UPDATED' and metadata #>> '{status,after}'='READY_FOR_REVIEW'
          and metadata #>> '{status,before}' <> 'READY_FOR_REVIEW'))
    order by occurred_at desc,id desc limit 1
  """).param("tenant",tenant).param("folder",folder.toString()).param("paper",paper.toString()).query { rs,_ ->
    ch.qamwaq.ritomer.workpapers.application.Submission(rs.getObject(1,UUID::class.java),rs.getObject(2,UUID::class.java))
  }.optional().orElse(null)

  override fun recipients(tenant: UUID, folder: UUID) = jdbc.sql("""
    select distinct on (w.id) w.id,a.metadata->>'correctionRecipientId' recipient, u.display_name
    from workpaper w join audit_event a on a.tenant_id=w.tenant_id and a.resource_id=w.id::text
    left join app_user u on u.id::text=a.metadata->>'correctionRecipientId'
    where w.tenant_id=:tenant and w.closing_folder_id=:folder and a.resource_type='WORKPAPER'
      and a.metadata->>'closingFolderId'=w.closing_folder_id::text and a.action='WORKPAPER.REVIEW_STATUS_CHANGED'
    order by w.id,a.occurred_at desc,a.id desc
  """).param("tenant",tenant).param("folder",folder).query { rs,_ ->
    rs.getObject(1,UUID::class.java) to rs.getString(2)?.let { CorrectionRecipient(UUID.fromString(it), rs.getString(3)) }
  }.list().mapNotNull { (paper,actor) -> actor?.let { paper to it } }.toMap()

  override fun openCorrections(tenant: UUID,folder: UUID) = jdbc.sql("""
    with recorded as (
      select distinct on(workpaper_id) workpaper_id,decision,'record:'||record_no as request_id
        from workpaper_basis_record
       where tenant_id=:tenant and closing_folder_id=:folder and decision in ('CHANGES_REQUESTED','REVIEWED')
       order by workpaper_id,record_no desc
    ), historical as (
      select distinct on(w.id) w.id as workpaper_id, a.metadata #>> '{status,after}' as decision,'audit:'||a.id as request_id
        from workpaper w join audit_event a on a.tenant_id=w.tenant_id and a.resource_id=w.id::text
       where w.tenant_id=:tenant and w.closing_folder_id=:folder and a.resource_type='WORKPAPER'
         and a.action='WORKPAPER.REVIEW_STATUS_CHANGED' and a.metadata->>'closingFolderId'=w.closing_folder_id::text
         and a.metadata #>> '{status,after}' in ('CHANGES_REQUESTED','REVIEWED')
       order by w.id,a.occurred_at desc,a.id desc
    )
    select workpaper_id,request_id from recorded where decision='CHANGES_REQUESTED'
    union all select h.workpaper_id,h.request_id from historical h where h.decision='CHANGES_REQUESTED'
      and not exists(select 1 from recorded r where r.workpaper_id=h.workpaper_id)
  """).param("tenant",tenant).param("folder",folder).query { rs,_ -> rs.getObject(1,UUID::class.java) to rs.getString(2) }.list().toMap()

  override fun latest(tenant: UUID, folder: UUID) = jdbc.sql("""
    select distinct on(workpaper_id) * from workpaper_basis_record
    where tenant_id=:tenant and closing_folder_id=:folder order by workpaper_id,record_no desc
  """).param("tenant",tenant).param("folder",folder).query { rs, _ ->
    WorkpaperBasisRecord(rs.getObject("workpaper_id",UUID::class.java),rs.getObject("recorded_at",OffsetDateTime::class.java),
      rs.getObject("actor_id",UUID::class.java),rs.getString("decision"),rs.getString("source_hash"),rs.getBigDecimal("source_amount").toPlainString(),
      rs.getInt("import_version"),rs.getInt("taxonomy_version"),rs.getString("note_text"),rs.getString("review_comment"),
      json.readValue<List<String>>(rs.getString("documents")),rs.getString("dependency_hash_v2"))
  }.list().associateBy { it.workpaperId }

  override fun record(tenant: UUID, folder: UUID, record: WorkpaperBasisRecord) {
    jdbc.sql("""
      insert into workpaper_basis_record(tenant_id,closing_folder_id,workpaper_id,recorded_at,actor_id,decision,
        source_hash,source_amount,import_version,taxonomy_version,note_text,review_comment,documents,dependency_hash_v2)
      values(:tenant,:folder,:paper,:at,:actor,:decision,:hash,:amount,:version,:taxonomy,:note,:comment,cast(:docs as jsonb),:dependency)
    """).param("tenant",tenant).param("folder",folder).param("paper",record.workpaperId).param("at",record.recordedAt)
      .param("actor",record.actor).param("decision",record.decision).param("hash",record.hash)
      .param("amount",record.amount.toBigDecimal()).param("version",record.importVersion).param("taxonomy",record.taxonomyVersion)
      .param("note",record.note).param("comment",record.reviewComment,java.sql.Types.VARCHAR)
      .param("docs",json.writeValueAsString(record.documents)).param("dependency",record.dependencyHash,java.sql.Types.VARCHAR).update()
  }
}
