package ch.qamwaq.ritomer.missions.infrastructure.persistence

import ch.qamwaq.ritomer.missions.application.AgentMissionRepository
import ch.qamwaq.ritomer.missions.domain.*
import ch.qamwaq.ritomer.shared.application.*
import com.fasterxml.jackson.databind.ObjectMapper
import java.sql.Timestamp
import java.util.UUID
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.transaction.support.TransactionTemplate
import javax.sql.DataSource

class JdbcAgentMissionRepository(source: DataSource, private val tx: TransactionTemplate, private val mapper: ObjectMapper,
  private val audit: AuditTrail, private val decisionDetails: Boolean = false) : AgentMissionRepository {
  private val jdbc = NamedParameterJdbcTemplate(source)
  private val scopeWhere = "tenant_id=:tenant and closing_folder_id=:folder and actor_id=:actor and account_code=:account"
  private fun params(scope: MissionScope) = MapSqlParameterSource().addValue("tenant", scope.tenantId)
    .addValue("folder", scope.folderId).addValue("actor", scope.actorId).addValue("account", scope.accountCode)
  override fun <T : Any> transaction(work: () -> T): T = requireNotNull(tx.execute { work() })

  private fun snapshots(sql: String, p: MapSqlParameterSource) = jdbc.query(sql, p) { rs, _ ->
    mapper.readValue(rs.getString("snapshot"), AgentMission::class.java)
  }

  override fun find(scope: MissionScope, id: UUID, lock: Boolean): AgentMission? =
    snapshots("select snapshot from agent_mission where $scopeWhere and id=:id" + if (lock) " for update" else "",
      params(scope).addValue("id", id)).singleOrNull()

  override fun list(scope: MissionScope) = snapshots("select snapshot from agent_mission where $scopeWhere order by started_at desc,id desc", params(scope))
  override fun open(tenantId: UUID) = snapshots("select snapshot from agent_mission where tenant_id=:tenant and status in ('RUNNING','WAITING')",
    MapSqlParameterSource("tenant", tenantId))
  override fun hasGrant(tenantId: UUID, trialId: UUID) = jdbc.queryForObject(
    "select exists(select 1 from agent_mission where tenant_id=:tenant and trial_id=:trial)",
    mapOf("tenant" to tenantId, "trial" to trialId), Boolean::class.java) == true

  override fun history(mission: AgentMission) = jdbc.query("""
    select e.* from agent_mission_event e join agent_mission m on m.tenant_id=e.tenant_id and m.id=e.mission_id
    where e.tenant_id=:tenant and m.closing_folder_id=:folder and m.actor_id=:actor and m.account_code=:account and m.id=:id
    and e.revision<=:revision order by e.revision
  """, params(mission.scope).addValue("id", mission.id).addValue("revision", mission.revision)) { rs, _ ->
    MissionEvent(rs.getInt("revision"), rs.getTimestamp("occurred_at").toInstant(), rs.getString("action"),
      rs.getObject("actor_id", UUID::class.java), rs.getObject("proposal_id", UUID::class.java), rs.getObject("proposal_version") as Int?,
      if (decisionDetails) rs.getString("decision_receipt")?.let { mapper.readValue(it, DecisionReceipt::class.java) } else null)
  }

  override fun create(mission: AgentMission): Boolean = jdbc.update("""
    insert into agent_mission(id,tenant_id,closing_folder_id,actor_id,account_code,status,started_at,deadline,revision,snapshot)
    values(:id,:tenant,:folder,:actor,:account,:status,:started,:deadline,1,cast(:snapshot as jsonb)) on conflict do nothing
  """, params(mission.scope).addValue("id", mission.id).addValue("status", mission.status.name)
    .addValue("started", Timestamp.from(mission.startedAt)).addValue("deadline", Timestamp.from(mission.deadline))
    .addValue("snapshot", mapper.writeValueAsString(mission))) == 1

  override fun record(mission: AgentMission, event: MissionEvent) {
    val p = params(mission.scope).addValue("id", mission.id).addValue("rev", mission.revision)
      .addValue("previous", mission.revision-1).addValue("trial", mission.trialId).addValue("status", mission.status.name)
      .addValue("snapshot", mapper.writeValueAsString(mission))
    if (mission.revision > 1) check(jdbc.update("""
      update agent_mission set status=:status,revision=:rev,trial_id=:trial,snapshot=cast(:snapshot as jsonb)
      where $scopeWhere and id=:id and revision=:previous and status in ('RUNNING','WAITING')
    """, p) == 1)
    val receiptJson = event.receipt?.let(mapper::writeValueAsString)
    check(decisionDetails || receiptJson == null)
    val receiptColumn = if (decisionDetails) ",decision_receipt" else ""
    val receiptValue = if (decisionDetails) ",cast(:receipt as jsonb)" else ""
    p.addValue("receipt", receiptJson)
    jdbc.update("""
      insert into agent_mission_event(tenant_id,mission_id,revision,occurred_at,action,actor_id,proposal_id,proposal_version$receiptColumn)
      values(:tenant,:id,:rev,:at,:action,:author,:proposal,:version$receiptValue)
    """, p.addValue("at", Timestamp.from(event.at)).addValue("action", event.action).addValue("author", event.actorId)
      .addValue("proposal", event.proposalId).addValue("version", event.proposalVersion))
    audit.append(AppendAuditEventCommand(tenantId = mission.scope.tenantId, actorUserId = event.actorId, actorSubject = null,
      actorRoles = if (event.actorId == null) emptySet() else setOf(mission.scope.role),
      correlation = AuditCorrelationContext(requestId = mission.id.toString()), action = "MISSION_"+event.action,
      resourceType = "AGENT_MISSION", resourceId = mission.id.toString(), metadata = mapOf("revision" to event.revision.toString(),
        "status" to mission.status.name,"proposal" to event.proposalId?.toString(),"version" to event.proposalVersion) + (event.receipt?.let {
        mapOf("closingFolderId" to mission.scope.folderId.toString(), "accountCode" to mission.scope.accountCode,
          "decision" to it.action.name, "fingerprint" to it.fingerprint, "baseRevision" to it.baseRevision,
          "proposedTarget" to it.proposedTarget, "correctedTarget" to it.correctedTarget,
          "appliedTarget" to it.appliedTarget, "mappingId" to it.mappingId?.toString())
      } ?: emptyMap())))
  }
}
