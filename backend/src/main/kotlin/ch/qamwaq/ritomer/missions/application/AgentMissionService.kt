package ch.qamwaq.ritomer.missions.application

import ch.qamwaq.ritomer.ai.access.*
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessStatus
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.mapping.access.*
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
  private val folders: ClosingFolderAccess, private val mapping: MappingMissionAccess,
  private val sdk: MissionSimulationAccess, private val clock: Clock, private val lifetime: Duration,
  private val assignmentsEnabled: Boolean = false,
  private val shared: SharedMissionCoordination? = null
) {
  private val assignmentFolders = shared ?: MissionAssignmentFolders.historical
  private val tools = AgentMissionTools(mapping, assignmentFolders)
  init { require(!lifetime.isNegative && !lifetime.isZero) }

  private fun scope(folder: UUID, account: String, current: TenantAccessContext = identity.resolveRequiredTenantAccess()): MissionScope {
    if ("ACCOUNTANT" !in current.effectiveRoles) throw AccessDeniedException("Accountant role required.")
    val historical = shared == null && current.tenantId == M2_SYNTHETIC_TENANT && folder == M2_SYNTHETIC_FOLDER && account == "1000"
    val assignment = assignmentsEnabled && account in M4_SYNTHETIC_ACCOUNTS && assignmentFolders.contains(current.tenantId, folder)
    if (!historical && !assignment) missing()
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
    MissionEvent(m.revision, at, action, actor, m.proposal?.id, m.proposal?.version, m.receipt)

  private fun recordChange(previous: AgentMission, next: AgentMission, at: Instant, action: String, author: UUID?): AgentMission {
    check(previous.status.open())
    val updated = next.copy(revision = previous.revision + 1)
    val expected = previous.takeIf { shared != null && it.status == MissionStatus.RUNNING && author == null }
    return if (store.record(updated, event(updated, at, action, author), expected)) updated else previous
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
  private fun locked(s: MissionScope, id: UUID, human: Boolean, expected: AgentMission? = null, work: (AgentMission) -> AgentMission): AgentMission =
    store.transaction {
      folders.lockRequired(s.tenantId, s.folderId)
      val m = store.find(s, id, true) ?: missing()
      if (human && scope(s.folderId, s.accountCode) != s) missing()
      if (expected != null && (!sameAttempt(m, expected) || (shared != null && !shared.owns(expected)))) return@transaction m
      val live = expire(m)
      if (live !== m) live else work(m)
    }

  fun start(folder: UUID, account: String, id: UUID): MissionView {
    val s = scope(folder, account)
    val coordination = shared ?: return runMission(s, id)
    return coordination.guarded(s.tenantId, id) { runMission(s, id) }
      ?: store.find(s, id)?.let(::view) ?: conflict()
  }

  private fun runMission(s: MissionScope, id: UUID): MissionView {
    val folder = s.folderId
    val account = s.accountCode
    val assignment = assignmentFolders.contains(s.tenantId, folder)
    val (m, created) = store.transaction {
      val lockedFolder = folders.lockRequired(s.tenantId, s.folderId)
      if (scope(folder, account) != s) missing()
      val draftRequired = assignment && lockedFolder.status != ClosingFolderAccessStatus.DRAFT
      if (shared == null && draftRequired) conflict()
      val existing = store.find(s, id, true)
      if (existing != null) return@transaction (if (shared != null) recoverShared(existing) else expire(existing)) to false
      if (draftRequired) conflict()
      store.list(s).firstOrNull { it.status.open() }?.let { other ->
        // Only the holder of that mission's guard may expire an executing worker.
        if (shared != null && other.status == MissionStatus.RUNNING) conflict()
        if (expire(other).status.open()) conflict()
      }
      val now = clock.instant()
      val mode = if (assignment) DecisionMode.ASSIGNMENT else DecisionMode.REVIEW_ONLY
      val mission = AgentMission(id, s, now, now.plus(lifetime), objective = "Préparer une proposition pour le compte $account", decisionMode = mode)
      if (!store.create(mission)) conflict()
      store.record(mission, event(mission, now, "STARTED", s.actorId))
      mission to true
    }
    if (!created) return view(m)

    var line: ch.qamwaq.ritomer.mapping.access.MissionAccount? = null
    val first = locked(s, id, true, m) { current ->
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
    val prepared = locked(s, id, true, first) { current ->
      if (current.status != MissionStatus.RUNNING) return@locked current
      val admitted = change(current, AgentMissionTools.CATALOG, next = current.copy(reads = 2))
      if (!admitted.status.open()) return@locked admitted
      catalog = tools.catalog(s)
      val read = expire(admitted)
      if (!read.status.open()) return@locked read
      if (catalog == null) return@locked close(read, MissionStatus.STALE)
      val grant = sdk.grantFor(MappingInferenceInput(accountData.code, accountData.label, requireNotNull(catalog).candidates)) ?: return@locked close(read, MissionStatus.UNAVAILABLE,"NO_SIMULATOR_GRANT")
      if (store.hasGrant(s.tenantId, grant.trialId)) return@locked close(read, MissionStatus.UNAVAILABLE,"GRANT_ALREADY_BOUND")
      binding = grant
      change(read,"SIMULATOR_RESERVED", next = read.copy(trialId = grant.trialId, requestSha256 = grant.requestSha256, attempts = 1))
    }
    if (!prepared.status.open()) return view(prepared)
    val grant = binding ?: return view(prepared)
    if (prepared.trialId != grant.trialId) return view(prepared)
    val candidates = requireNotNull(catalog)
    val input = MappingInferenceInput(accountData.code, accountData.label, candidates.candidates)
    val attempt = sdk.simulate(input, grant) { consume ->
      var consumed = false
      locked(s, id, true, prepared) { current ->
        if (!sameAttempt(current, prepared)) return@locked current
        if (!tools.current(s, accountData, candidates)) return@locked close(current, MissionStatus.STALE)
        val live = expire(current)
        if (live.status == MissionStatus.RUNNING) consumed = consume() && (shared?.consume(prepared) ?: true)
        live
      }
      consumed
    }
    if (shared != null && attempt.source == MappingInferenceSource.SIMULATOR && attempt.trialId == grant.trialId) {
      store.transaction { shared.receive(prepared, attempt.result.javaClass.simpleName.uppercase(java.util.Locale.ROOT)) }
    }
    return view(locked(s, id, true, prepared) { current ->
      if (!sameAttempt(current, prepared)) return@locked current
      if (shared != null && !shared.owns(prepared)) return@locked current
      val evidence = shared?.evidence(current) ?: sdk.inspect(grant)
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

  private fun sameAttempt(current: AgentMission, expected: AgentMission) =
    current.status == MissionStatus.RUNNING && current.scope == expected.scope && current.id == expected.id &&
      current.revision == expected.revision && current.trialId == expected.trialId && current.requestSha256 == expected.requestSha256

  fun decide(folder: UUID, account: String, id: UUID, decision: MissionDecision): MissionView {
    val s = scope(folder, account)
    val proposalRequired = decision.action != ReviewAction.CANCEL
    if (decision.revision < 1 || (proposalRequired && (decision.proposalId == null || decision.proposalVersion == null)) ||
        ((decision.proposalId == null) != (decision.proposalVersion == null)) ||
        (decision.proposalVersion != null && decision.proposalVersion < 1) || (decision.action == ReviewAction.CORRECT &&
        (decision.targetCode.isNullOrBlank() || decision.targetCode.length > 120)) ||
        (decision.action != ReviewAction.CORRECT && decision.targetCode != null)) {
      throw ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid decision payload")
    }
    val outcome = when (decision.action) {
      ReviewAction.AGREE -> MissionStatus.AGREED
      ReviewAction.ACCEPT, ReviewAction.CORRECT -> MissionStatus.APPLIED
      ReviewAction.REJECT -> MissionStatus.REJECTED
      ReviewAction.CANCEL -> MissionStatus.CANCELLED
    }
    val result = store.transaction {
      val lockedFolder = folders.lockRequired(s.tenantId, folder)
      val m = store.find(s, id, true) ?: missing()
      val access = identity.resolveRequiredTenantAccess()
      if (scope(folder, account, access) != s) missing()
      val draftRequired = assignmentFolders.contains(s.tenantId, folder) && lockedFolder.status != ClosingFolderAccessStatus.DRAFT
      if (shared == null && draftRequired) conflict()
      val assignment = m.decisionMode == DecisionMode.ASSIGNMENT
      if ((assignment && decision.action == ReviewAction.AGREE) || (!assignment && outcome == MissionStatus.APPLIED)) conflict()
      if (decision.proposalId != m.proposal?.id || decision.proposalVersion != m.proposal?.version) conflict()
      if (m.status == outcome && decision.revision == m.revision - 1) {
        if (assignment && outcome != MissionStatus.CANCELLED &&
          (m.receipt?.action != decision.action || m.receipt.correctedTarget != decision.targetCode)) conflict()
        return@transaction m
      }
      if (draftRequired || m.revision != decision.revision || !m.status.open()) conflict()
      val p = m.proposal
      if (m.status == MissionStatus.WAITING) {
        if (p == null) conflict()
        val catalog = tools.catalog(s)
        if (catalog == null || !tools.current(s, p, catalog)) return@transaction close(m, MissionStatus.STALE)
        if (decision.action == ReviewAction.CORRECT &&
          (decision.targetCode == p.targetCode || catalog.candidates.none { it.code == decision.targetCode })) conflict()
      } else if (decision.action != ReviewAction.CANCEL) conflict()

      // One admission instant for the mutation, decision and event, even if the write crosses the deadline.
      val admittedAt = clock.instant()
      if (admittedAt >= m.deadline) return@transaction expire(m, admittedAt)
      if (assignment && decision.action != ReviewAction.CANCEL) {
        val proposal = requireNotNull(p)
        val applied = if (outcome == MissionStatus.APPLIED)
          mapping.applyToFreeAccount(access, folder, account, decision.targetCode ?: proposal.targetCode) else null
        val receipt = DecisionReceipt(decision.action, m.revision, proposal.id, proposal.version, proposal.fingerprint,
          proposal.targetCode, decision.targetCode, applied?.targetCode, applied?.id, s.actorId, admittedAt)
        recordChange(m, m.copy(status = outcome, receipt = receipt), admittedAt, decision.action.name, s.actorId)
      } else {
        val detail = if (outcome == MissionStatus.CANCELLED && m.status == MissionStatus.RUNNING && m.trialId != null)
          "CANCELLED_" + interruption(m).second else outcome.name
        recordChange(m, m.copy(status = outcome), admittedAt, detail, s.actorId)
      }
    }
    if (result.status != outcome) conflict()
    return view(result)
  }

  private fun interruption(m: AgentMission): Pair<MissionStatus, String> {
    val id = m.trialId ?: return MissionStatus.INTERRUPTED to "INTERRUPTED_BEFORE_INFERENCE"
    val evidence = shared?.evidence(m) ?: sdk.inspect(SimulationGrant(id, requireNotNull(m.requestSha256)))
    return when (evidence) {
      SimulationEvidence.UNUSED -> MissionStatus.INTERRUPTED to "INTERRUPTED_BEFORE_CONSUMPTION"
      SimulationEvidence.CONSUMED -> MissionStatus.UNKNOWN_RESULT to "CONSUMED_NO_RECEIPT"
      SimulationEvidence.RECEIPT -> MissionStatus.UNKNOWN_RESULT to "RECEIPT_WITHOUT_DURABLE_RESULT"
      SimulationEvidence.UNCERTAIN -> MissionStatus.UNKNOWN_RESULT to "UNVERIFIED_CONSUMPTION"
    }
  }

  /** Called with the execution guard and the business row locked. No path here invokes the simulator. */
  private fun recoverShared(current: AgentMission): AgentMission {
    if (shared?.owns(current) != true) return current
    if (current.status != MissionStatus.RUNNING) return expire(current)
    val (status, detail) = interruption(current)
    return recordChange(current, current.copy(status = status), clock.instant(), detail, null)
  }

  /** Shared workers reconcile under the execution guard. The local rail has a single backend. */
  fun reconcile(startup: Boolean) {
    if (shared != null) {
      for (tenant in shared.tenants()) for (candidate in store.open(tenant)) {
        if (candidate.decisionMode != DecisionMode.ASSIGNMENT || !shared.contains(tenant, candidate.scope.folderId)) continue
        shared.guarded(tenant, candidate.id) {
          store.transaction {
            folders.lockRequired(tenant, candidate.scope.folderId)
            val current = store.find(candidate.scope, candidate.id, true) ?: return@transaction Unit
            recoverShared(current)
            Unit
          }
        }
      }
      return
    }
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
