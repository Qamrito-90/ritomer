package ch.qamwaq.ritomer.missions.application

import ch.qamwaq.ritomer.ai.access.*
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.access.M2_SYNTHETIC_FOLDER
import ch.qamwaq.ritomer.mapping.access.M2_SYNTHETIC_TENANT
import ch.qamwaq.ritomer.missions.domain.*
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID
import org.springframework.http.HttpStatus
import org.springframework.security.access.AccessDeniedException
import org.springframework.web.server.ResponseStatusException

class AgentMissionService(
  private val store: AgentMissionRepository, private val identity: TenantAccessResolver,
  private val folders: ClosingFolderAccess, private val tools: AgentMissionTools,
  private val sdk: MissionSimulationAccess, private val clock: Clock, private val lifetime: Duration
) {
  init { require(!lifetime.isNegative && !lifetime.isZero) }

  private fun scope(folder: UUID, account: String): MissionScope {
    val current = identity.resolveRequiredTenantAccess()
    if ("ACCOUNTANT" !in current.effectiveRoles) throw AccessDeniedException("Accountant role required.")
    if (current.tenantId != M2_SYNTHETIC_TENANT || folder != M2_SYNTHETIC_FOLDER || account != "1000") missing()
    return MissionScope(current.tenantId, folder, current.actorUserId, account)
  }

  private fun missing(): Nothing = throw ResponseStatusException(HttpStatus.NOT_FOUND)
  private fun conflict(): Nothing = throw ResponseStatusException(HttpStatus.CONFLICT)
  private fun view(m: AgentMission) = MissionView(m, store.history(m))
  fun list(folder: UUID, account: String) = store.list(scope(folder, account)).map(::view)
  fun get(folder: UUID, account: String, id: UUID): MissionView {
    val s = scope(folder, account)
    return view(store.find(s, id) ?: missing())
  }

  private fun event(m: AgentMission, at: Instant, action: String, actor: UUID?) =
    MissionEvent(m.revision, at, action, actor, m.proposal?.id, m.proposal?.version)

  private fun recordChange(previous: AgentMission, next: AgentMission, at: Instant, action: String, author: UUID?): AgentMission {
    check(previous.status.open())
    val updated = next.copy(revision = previous.revision + 1)
    store.record(updated, event(updated, at, action, author))
    return updated
  }

  private fun change(m: AgentMission, action: String, author: UUID? = null, next: AgentMission = m): AgentMission {
    // Use one instant for admission and for the durable event after any slow reads.
    val now = clock.instant()
    if (now >= m.deadline) return expire(m, now)
    return recordChange(m, next, now, action, author)
  }
  private fun close(m: AgentMission, status: MissionStatus, detail: String = status.name, author: UUID? = null) =
    change(m, detail, author, m.copy(status = status))

  private fun expire(m: AgentMission, now: Instant = clock.instant()): AgentMission {
    if (!m.status.open() || now < m.deadline) return m
    val detail = if (m.status == MissionStatus.RUNNING && m.trialId != null) "EXPIRED_" + interruption(m).second else "EXPIRED"
    return recordChange(m, m.copy(status = MissionStatus.EXPIRED), now, detail, null)
  }

  /** Lock order is the same for commands and the lifecycle. The SDK runs outside these transactions. */
  private fun locked(s: MissionScope, id: UUID, human: Boolean, work: (AgentMission) -> AgentMission): AgentMission =
    store.transaction {
      folders.lockRequired(s.tenantId, s.folderId)
      val m = store.find(s, id, true) ?: missing()
      if (human && scope(s.folderId, s.accountCode) != s) missing()
      val live = expire(m)
      if (live !== m) live else work(m)
    }

  fun start(folder: UUID, account: String, id: UUID): MissionView {
    val s = scope(folder, account)
    val (m, created) = store.transaction {
      folders.lockRequired(s.tenantId, s.folderId)
      if (scope(folder, account) != s) missing()
      val existing = store.find(s, id, true)
      if (existing != null) return@transaction expire(existing) to false
      store.list(s).firstOrNull { it.status.open() }?.let { if (expire(it).status.open()) conflict() }
      val now = clock.instant()
      val mission = AgentMission(id, s, now, now.plus(lifetime))
      if (!store.create(mission)) conflict()
      store.record(mission, event(mission, now, "STARTED", s.actorId))
      mission to true
    }
    if (!created) return view(m)

    var line: ch.qamwaq.ritomer.mapping.access.MissionAccount? = null
    val first = locked(s, id, true) { current ->
      if (current.status != MissionStatus.RUNNING) return@locked current
      val admitted = change(current, AgentMissionTools.ACCOUNT, next = current.copy(reads = 1))
      if (!admitted.status.open()) return@locked admitted
      line = tools.account(s)
      val read = expire(admitted)
      if (line == null && read.status.open()) close(read, MissionStatus.STALE) else read
    }
    if (!first.status.open()) return view(first)
    val accountData = line ?: return view(first)
    var catalog: ch.qamwaq.ritomer.mapping.access.MissionCatalog? = null
    var binding: SimulationGrant? = null
    val prepared = locked(s, id, true) { current ->
      if (current.status != MissionStatus.RUNNING) return@locked current
      val admitted = change(current, AgentMissionTools.CATALOG, next = current.copy(reads = 2))
      if (!admitted.status.open()) return@locked admitted
      catalog = tools.catalog()
      val read = expire(admitted)
      if (!read.status.open()) return@locked read
      if (catalog == null) return@locked close(read, MissionStatus.STALE)
      val grant = sdk.currentGrant() ?: return@locked close(read, MissionStatus.UNAVAILABLE,"NO_SIMULATOR_GRANT")
      if (store.hasGrant(s.tenantId, grant.trialId)) return@locked close(read, MissionStatus.UNAVAILABLE,"GRANT_ALREADY_BOUND")
      binding = grant
      change(read,"SIMULATOR_RESERVED", next = read.copy(trialId = grant.trialId, requestSha256 = grant.requestSha256, attempts = 1))
    }
    if (!prepared.status.open()) return view(prepared)
    val grant = binding ?: return view(prepared)
    val candidates = requireNotNull(catalog)
    val input = MappingInferenceInput(accountData.code, accountData.label, candidates.candidates)
    val attempt = sdk.simulate(input, grant) { consume ->
      var consumed = false
      locked(s, id, true) { current ->
        if (current.status != MissionStatus.RUNNING) return@locked current
        if (!tools.current(s, accountData, candidates)) return@locked close(current, MissionStatus.STALE)
        val live = expire(current)
        if (live.status == MissionStatus.RUNNING) consumed = consume()
        live
      }
      consumed
    }
    return view(locked(s, id, true) { current ->
      if (current.status != MissionStatus.RUNNING) return@locked current
      val evidence = sdk.inspect(grant)
      if (evidence != SimulationEvidence.RECEIPT || attempt.trialId != grant.trialId || attempt.source != MappingInferenceSource.SIMULATOR) {
        val (status, detail) = interruption(current)
        return@locked close(current, status, detail)
      }
      if (!tools.current(s, accountData, candidates)) return@locked close(current, MissionStatus.STALE)
      when (val result = attempt.result) {
        is MappingInferenceResult.Suggestion -> {
          val verified = tools.proposal(s, accountData, candidates, result.targetCode) ?: return@locked close(current, MissionStatus.UNAVAILABLE,"INVALID_TARGET")
          val p = Proposal(UUID.randomUUID(), 1, verified.fingerprint, accountData.label, verified.targetCode, verified.targetLabel,
            verified.evidence, accountData.importVersion, candidates.version, candidates.hash)
          change(current,"AWAITING_DECISION", next = current.copy(status = MissionStatus.WAITING, proposal = p))
        }
        is MappingInferenceResult.Abstention -> close(current, MissionStatus.ABSTAINED,"ABSTAINED_"+result.reason.name)
        MappingInferenceResult.Timeout -> close(current, MissionStatus.UNKNOWN_RESULT,"SIMULATOR_TIMEOUT")
        MappingInferenceResult.Invalid -> close(current, MissionStatus.UNAVAILABLE,"INVALID_OUTPUT")
        MappingInferenceResult.Unavailable -> close(current, MissionStatus.UNAVAILABLE,"SIMULATOR_UNAVAILABLE")
      }
    })
  }

  fun decide(folder: UUID, account: String, id: UUID, decision: MissionDecision): MissionView {
    val s = scope(folder, account)
    val outcome = when (decision.action) {
      ReviewAction.AGREE -> MissionStatus.AGREED
      ReviewAction.REJECT -> MissionStatus.REJECTED
      ReviewAction.CANCEL -> MissionStatus.CANCELLED
    }
    val result = locked(s, id, true) { m ->
      if (decision.proposalId != m.proposal?.id || decision.proposalVersion != m.proposal?.version) conflict()
      if (m.status == outcome && decision.revision == m.revision-1) return@locked m
      if (m.revision != decision.revision || !m.status.open()) conflict()
      if (m.status == MissionStatus.WAITING) {
        val proposal = m.proposal ?: conflict()
        if (!tools.current(s, proposal)) return@locked close(m, MissionStatus.STALE)
      } else if (decision.action != ReviewAction.CANCEL) {
        conflict()
      }
      val live = expire(m)
      if (!live.status.open()) return@locked live
      val detail = if (outcome == MissionStatus.CANCELLED && live.status == MissionStatus.RUNNING && live.trialId != null)
        "CANCELLED_" + interruption(live).second else outcome.name
      close(live, outcome, detail, s.actorId)
    }
    if (result.status != outcome) conflict() // Expiry/staleness already committed.
    return view(result)
  }

  private fun interruption(m: AgentMission): Pair<MissionStatus, String> {
    val id = m.trialId ?: return MissionStatus.INTERRUPTED to "INTERRUPTED_BEFORE_INFERENCE"
    val evidence = sdk.inspect(SimulationGrant(id, requireNotNull(m.requestSha256)))
    return when (evidence) {
      SimulationEvidence.UNUSED -> MissionStatus.INTERRUPTED to "INTERRUPTED_BEFORE_CONSUMPTION"
      SimulationEvidence.CONSUMED -> MissionStatus.UNKNOWN_RESULT to "CONSUMED_NO_RECEIPT"
      SimulationEvidence.RECEIPT -> MissionStatus.UNKNOWN_RESULT to "RECEIPT_WITHOUT_DURABLE_RESULT"
      SimulationEvidence.UNCERTAIN -> MissionStatus.UNKNOWN_RESULT to "UNVERIFIED_CONSUMPTION"
    }
  }

  /** One local backend owns the disposable instance. At startup there are no live requests from its predecessor. */
  fun reconcile(startup: Boolean) {
    store.open(M2_SYNTHETIC_TENANT).forEach { open ->
      if (startup || clock.instant() >= open.deadline) locked(open.scope, open.id, false) { m ->
        if (startup && m.status == MissionStatus.RUNNING) {
          val (status, detail) = interruption(m)
          close(m, status, detail)
        } else m
      }
    }
  }
}
