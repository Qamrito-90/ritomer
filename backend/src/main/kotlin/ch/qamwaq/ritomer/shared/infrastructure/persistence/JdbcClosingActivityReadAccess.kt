package ch.qamwaq.ritomer.shared.infrastructure.persistence

import ch.qamwaq.ritomer.shared.application.*
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.context.annotation.Profile
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@Profile("local")
@org.springframework.boot.autoconfigure.condition.ConditionalOnExpression("\${ritomer.activity.enabled:false} or \${ritomer.portfolio.enabled:false}")
class JdbcClosingActivityReadAccess(private val jdbc:JdbcClient):ClosingActivityReadAccess {
  override fun list(tenant:UUID,folder:UUID,before:OffsetDateTime?,beforeId:UUID?,objectType:String?,objectId:String?,limit:Int,family:ActivityFamily?):List<ClosingActivity> {
    val sql=buildString {
      append("""select a.id,a.occurred_at,coalesce(u.display_name,a.actor_user_id::text),a.action,a.resource_type,a.resource_id,
        a.metadata->>'accountCode' account_code,a.metadata->>'anchorCode' anchor_code,
        coalesce(a.metadata->>'journalRevision',a.metadata->>'revision',a.metadata->>'importVersion',a.metadata->>'latestImportVersion',a.metadata->>'version') as version,
        coalesce(a.metadata #>> '{status,after}',a.metadata #>> '{verificationStatus,after}',a.metadata->>'operation') as decision,
        coalesce(a.metadata #>> '{status,before}',a.metadata #>> '{targetCode,before}',a.metadata #>> '{verificationStatus,before}',
          a.metadata->>'fromWorkpaperId',case when a.metadata->>'operation'='UNLINK' then a.metadata->>'workpaperId' end) as prior_value,
        coalesce(a.metadata #>> '{status,after}',a.metadata #>> '{targetCode,after}',a.metadata #>> '{verificationStatus,after}',
          case when a.metadata->>'operation' in ('LINK','MOVE') then a.metadata->>'workpaperId' end) as new_value
        from audit_event a left join app_user u on u.id=a.actor_user_id
        where a.tenant_id=:tenant and a.action in (:actions) and
        ((a.resource_type='CLOSING_FOLDER' and a.resource_id=:folder) or a.metadata->>'closingFolderId'=:folder)""")
      if(before!=null)append(" and (a.occurred_at,a.id)<(:before,:beforeId)")
      if(objectType!=null)append(" and a.resource_type=:kind and a.resource_id=:objectId")
      append(" order by a.occurred_at desc,a.id desc limit :limit")
    }
    val actions=family?.let { selection -> ACTIONS.filter { action -> selection.prefixes.any(action::startsWith) } } ?: ACTIONS
    var statement=jdbc.sql(sql).param("tenant",tenant).param("folder",folder.toString()).param("limit",limit).param("actions",actions)
    if(before!=null)statement=statement.param("before",before).param("beforeId",requireNotNull(beforeId))
    if(objectType!=null)statement=statement.param("kind",objectType).param("objectId",requireNotNull(objectId))
    return statement.query { rs,_ -> ClosingActivity(rs.getObject(1,UUID::class.java),rs.getObject(2,OffsetDateTime::class.java),
      rs.getString(3),rs.getString(4),rs.getString(5),rs.getString(6),rs.getString(7),rs.getString(8),rs.getString(9),rs.getString(10),rs.getString(11),rs.getString(12)) }.list()
  }

  companion object {
    private val ACTIONS=setOf("CLOSING_FOLDER.CREATED","CLOSING_FOLDER.UPDATED","CLOSING_FOLDER.ARCHIVED","BALANCE_IMPORT.CREATED",
      "MANUAL_MAPPING.CREATED","MANUAL_MAPPING.UPDATED","MANUAL_MAPPING.DELETED","WORKPAPER.CREATED","WORKPAPER.UPDATED",
      "WORKPAPER.REVIEW_STATUS_CHANGED","DOCUMENT.CREATED","DOCUMENT.VERIFICATION_UPDATED","EXPORT_PACK.CREATED",
      "adjustment.draft.saved","adjustment.draft.discarded","adjustment.applied","adjustment.reversed","adjustment.journal.prepared",
      "closing.review.correction.linked","closing.review.concluded","closing.revision.opened","closing.successor.created","mapping.flag.opened","mapping.flag.resolved",
      "document.library.uploaded","document.library.replaced","document.library.linked","document.library.archived")
  }
}
