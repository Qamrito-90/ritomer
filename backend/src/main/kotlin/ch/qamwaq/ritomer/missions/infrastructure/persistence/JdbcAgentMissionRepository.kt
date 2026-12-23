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

class JdbcAgentMissionRepository(private val source: DataSource, private val tx: TransactionTemplate, private val mapper: ObjectMapper,
  private val audit: AuditTrail, private val decisionDetails: Boolean = false,
  private val guard: JdbcSharedMissionCoordination? = null) : AgentMissionRepository {
  private val sharedAssignments = guard != null
  private val sharedRows = if (sharedAssignments) " and shared_folder_id=closing_folder_id" else ""
  private val jdbc = NamedParameterJdbcTemplate(source)
  private val scopeWhere = "tenant_id=:tenant and closing_folder_id=:folder and actor_id=:actor and account_code=:account$sharedRows"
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
  override fun open(tenantId: UUID) = snapshots("select snapshot from agent_mission where tenant_id=:tenant and status in ('RUNNING','WAITING')$sharedRows",
    MapSqlParameterSource("tenant", tenantId))
  override fun hasGrant(tenantId: UUID, trialId: UUID) = jdbc.queryForObject(
    "select exists(select 1 from agent_mission where tenant_id=:tenant and trial_id=:trial)",
    mapOf("tenant" to tenantId, "trial" to trialId), Boolean::class.java) == true

  override fun history(mission: AgentMission) = jdbc.query("""
    select e.* from agent_mission_event e join agent_mission m on m.tenant_id=e.tenant_id and m.id=e.mission_id
    where e.tenant_id=:tenant and m.closing_folder_id=:folder and m.actor_id=:actor and m.account_code=:account and m.id=:id
    ${if (sharedAssignments) "and m.shared_folder_id=m.closing_folder_id" else ""} and e.revision<=:revision order by e.revision
  """, params(mission.scope).addValue("id", mission.id).addValue("revision", mission.revision)) { rs, _ ->
    MissionEvent(rs.getInt("revision"), rs.getTimestamp("occurred_at").toInstant(), rs.getString("action"),
      rs.getObject("actor_id", UUID::class.java), rs.getObject("proposal_id", UUID::class.java), rs.getObject("proposal_version") as Int?,
      if (decisionDetails) rs.getString("decision_receipt")?.let { mapper.readValue(it, DecisionReceipt::class.java) } else null)
  }

  override fun create(mission: AgentMission): Boolean = jdbc.update("""
    insert into agent_mission(id,tenant_id,closing_folder_id,actor_id,account_code,status,started_at,deadline,revision,snapshot${if (sharedAssignments) ",shared_folder_id" else ""})
    select :id,:tenant,:folder,:actor,:account,:status,:started,:deadline,1,cast(:snapshot as jsonb)${if (sharedAssignments) ",:folder" else ""}
    ${guard?.let { "where " + it.ownership } ?: ""} on conflict do nothing
  """, params(mission.scope).addValue("id", mission.id).addValue("status", mission.status.name)
    .addValue("started", Timestamp.from(mission.startedAt)).addValue("deadline", Timestamp.from(mission.deadline))
    .addValue("snapshot", mapper.writeValueAsString(mission)).apply { guard?.let { addValues(it.guardBinding(mission).values) } }) == 1

  override fun record(mission: AgentMission, event: MissionEvent, guardedPrevious: AgentMission?): Boolean {
    val p = params(mission.scope).addValue("id", mission.id).addValue("rev", mission.revision)
      .addValue("previous", mission.revision-1).addValue("trial", mission.trialId).addValue("status", mission.status.name)
      .addValue("snapshot", mapper.writeValueAsString(mission))
    if (mission.revision > 1) {
      val fence = guardedPrevious?.let { expected ->
        require(expected.id == mission.id && expected.scope == mission.scope && expected.revision + 1 == mission.revision)
        val owner = requireNotNull(guard)
        p.addValues(owner.guardBinding(expected).values)
          .addValue("expectedStatus", expected.status.name)
          .addValue("expectedTrial", expected.trialId)
          .addValue("expectedHash", expected.requestSha256)
        """and status=:expectedStatus and trial_id is not distinct from cast(:expectedTrial as uuid)
           and (snapshot->>'requestSha256') is not distinct from cast(:expectedHash as text) and ${owner.ownership}"""
      }.orEmpty()
      val changed = jdbc.update("""
        update agent_mission set status=:status,revision=:rev,trial_id=:trial,snapshot=cast(:snapshot as jsonb)
        where $scopeWhere and id=:id and revision=:previous and status in ('RUNNING','WAITING') $fence
      """, p)
      if (guardedPrevious != null && changed == 0) return false
      check(changed == 1)
    }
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
    return true
  }
}


/** One outstanding guard uses one pool connection. Two guards leave three of the shared pool's five connections for business SQL. */
class JdbcSharedMissionCoordination(private val source: DataSource) :
    ch.qamwaq.ritomer.missions.application.SharedMissionCoordination {
  private val jdbc = NamedParameterJdbcTemplate(source)
  private val permits = java.util.concurrent.Semaphore(2)
  private val owner = ThreadLocal<Int>()

  override fun tenants(): List<UUID> = jdbc.jdbcTemplate.query(
    "select tenant_id from m5_mission_folder order by slot"
  ) { rs, _ -> rs.getObject(1, UUID::class.java) }

  override fun contains(tenant: UUID, folder: UUID) = jdbc.queryForObject(
    "select exists(select 1 from m5_mission_folder where tenant_id=:tenant and closing_folder_id=:folder)",
    mapOf("tenant" to tenant, "folder" to folder), Boolean::class.java
  ) == true

  override fun <T : Any> guarded(tenant: UUID, mission: UUID, work: () -> T): T? {
    check(owner.get() == null && !org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
    if (!permits.tryAcquire()) return null
    try {
      // A raw connection is deliberately not bound to Spring. Committing a business
      // transaction cannot release this transaction-scoped advisory lock.
      source.connection.use { guard ->
        guard.autoCommit = false
        try {
          val pid = guard.prepareStatement("select pg_backend_pid(), pg_try_advisory_xact_lock(?,?)").use { stmt ->
            stmt.setInt(1, tenant.hashCode())
            stmt.setInt(2, mission.hashCode())
            stmt.executeQuery().use { rs -> check(rs.next()); if (rs.getBoolean(2)) rs.getInt(1) else null }
          } ?: return null
          owner.set(pid)
          return work()
        } finally {
          owner.remove()
          if (!guard.isClosed) guard.rollback()
        }
      }
    } finally {
      permits.release()
    }
  }

  internal fun guardBinding(m: AgentMission) = MapSqlParameterSource("pid", owner.get())
    .addValue("firstKey", m.scope.tenantId.hashCode().toUInt().toLong())
    .addValue("secondKey", m.id.hashCode().toUInt().toLong())

  private fun binding(m: AgentMission) = guardBinding(m)
    .addValue("tenant", m.scope.tenantId).addValue("folder", m.scope.folderId).addValue("mission", m.id)
    .addValue("actor", m.scope.actorId).addValue("account", m.scope.accountCode)
    .addValue("trial", requireNotNull(m.trialId)).addValue("hash", requireNotNull(m.requestSha256))
    .addValue("revision", m.revision)

  private val expected = """tenant_id=:tenant and id=:mission and closing_folder_id=:folder and shared_folder_id=:folder
    and actor_id=:actor and account_code=:account and trial_id=:trial and snapshot->>'requestSha256'=:hash
    and revision=:revision and status='RUNNING'"""
  internal val ownership = """exists(select 1 from pg_locks where locktype='advisory' and granted
    and database=(select oid from pg_database where datname=current_database()) and pid=:pid
    and classid::bigint=:firstKey and objid::bigint=:secondKey and objsubid=2)"""

  override fun owns(expected: AgentMission) = jdbc.queryForObject("select $ownership", guardBinding(expected), Boolean::class.java) == true

  override fun consume(expected: AgentMission) = jdbc.update(
    "update agent_mission set transport_consumed=true where ${this.expected} and $ownership and not transport_consumed",
    binding(expected)
  ) == 1

  override fun receive(expected: AgentMission, result: String) = jdbc.update(
    """update agent_mission set transport_receipt=:result where ${this.expected} and $ownership
       and transport_consumed and transport_receipt is null""",
    binding(expected).addValue("result", result)
  ) == 1

  override fun evidence(expected: AgentMission): ch.qamwaq.ritomer.ai.access.SimulationEvidence {
    val rows = jdbc.query("select transport_consumed,transport_receipt from agent_mission where ${this.expected}", binding(expected)) { rs, _ ->
      when {
        rs.getString(2) != null -> ch.qamwaq.ritomer.ai.access.SimulationEvidence.RECEIPT
        rs.getBoolean(1) -> ch.qamwaq.ritomer.ai.access.SimulationEvidence.CONSUMED
        else -> ch.qamwaq.ritomer.ai.access.SimulationEvidence.UNUSED
      }
    }
    return rows.singleOrNull() ?: ch.qamwaq.ritomer.ai.access.SimulationEvidence.UNCERTAIN
  }
}
