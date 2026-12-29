package ch.qamwaq.ritomer.missions

import ch.qamwaq.ritomer.ai.access.*
import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.identity.access.*
import ch.qamwaq.ritomer.mapping.access.*
import ch.qamwaq.ritomer.missions.application.*
import ch.qamwaq.ritomer.missions.domain.*
import java.time.Clock
import java.time.Duration
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.assertj.core.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.security.access.AccessDeniedException
import org.springframework.web.server.ResponseStatusException

/** Two service objects share the committed store, not instance-local locks or attempt state. */
class SharedMissionCoordinationTest {
  private val tenantA = UUID.randomUUID()
  private val tenantB = UUID.randomUUID()
  private val folderA = UUID.randomUUID()
  private val folderB = UUID.randomUUID()
  private val store: MemoryMissions by lazy { MemoryMissions { coordination.owns(it) } }
  private val assignments = ConcurrentHashMap<Pair<UUID, UUID>, AppliedMissionMapping>()
  private val active = ConcurrentHashMap<Pair<UUID, UUID>, UUID>()
  private val owner = ThreadLocal<UUID>()
  private val evidence = ConcurrentHashMap<UUID, SimulationEvidence>()
  private var beforeDispatch: () -> Unit = {}
  private var afterCommit: () -> Unit = {}
  private var afterReceipt: () -> Unit = {}
  private var duringProposal: () -> Unit = {}
  private var duringInvocation: () -> Unit = {}
  private var simulatorResult: MappingInferenceResult = MappingInferenceResult.Suggestion("T1")
  private var sends = 0
  private class TestClock : Clock() {
    @Volatile var time = java.time.Instant.parse("2026-12-06T00:00:00Z")
    override fun instant() = time
    override fun getZone() = java.time.ZoneOffset.UTC
    override fun withZone(zone: java.time.ZoneId): Clock = Clock.fixed(time, zone)
  }
  private val clock = TestClock()

  private val coordination: SharedMissionCoordination = object : SharedMissionCoordination {
    override fun contains(tenant: UUID, folder: UUID) = tenant to folder in setOf(tenantA to folderA, tenantB to folderB)
    override fun tenants() = listOf(tenantA, tenantB)
    override fun <T : Any> guarded(tenant: UUID, mission: UUID, work: () -> T): T? {
      val key = tenant to mission
      val token = UUID.randomUUID()
      if (active.putIfAbsent(key, token) != null) return null
      val previous = owner.get()
      owner.set(token)
      return try { work() } finally {
        active.remove(key, token)
        if (previous == null) owner.remove() else owner.set(previous)
      }
    }
    override fun owns(expected: AgentMission) = owner.get()?.let { it == active[expected.scope.tenantId to expected.id] } == true
    override fun consume(expected: AgentMission): Boolean {
      check(store.find(expected.scope, expected.id) == expected && owns(expected))
      val consumed = evidence.putIfAbsent(expected.id, SimulationEvidence.CONSUMED) == null
      if (consumed) afterCommit()
      return consumed
    }
    override fun receive(expected: AgentMission, result: String): Boolean {
      val recorded = store.find(expected.scope, expected.id) == expected && owns(expected) &&
        evidence.replace(expected.id, SimulationEvidence.CONSUMED, SimulationEvidence.RECEIPT)
      if (recorded) afterReceipt()
      return recorded
    }
    override fun evidence(expected: AgentMission) = evidence[expected.id] ?: SimulationEvidence.UNUSED
  }

  private val mapping = object : MappingMissionAccess {
    override fun applyToFreeAccount(access: TenantAccessContext, folder: UUID, account: String, target: String): AppliedMissionMapping {
      val row = AppliedMissionMapping(UUID.randomUUID(), target)
      check(assignments.putIfAbsent(access.tenantId to folder, row) == null)
      return row
    }
    override fun freeAccount(tenant: UUID, folder: UUID, account: String) =
      MissionAccount(account, "Banque CHF", 1).takeIf { coordination.contains(tenant, folder) && !assignments.containsKey(tenant to folder) }
    override fun catalog() = MissionCatalog(2, AgentMissionTools.M4_TAXONOMY_HASH, (1..24).map { MappingInferenceCandidate("T$it", "Leaf $it") })
    override fun proposal(folder: UUID, account: MissionAccount, catalog: MissionCatalog, target: String): MissionMappingProposal {
      duringProposal()
      return MissionMappingProposal(target, target, "b".repeat(64), listOf("ACCOUNT_LABEL","TARGET_TAXONOMY"))
    }
  }
  private val archived = mutableSetOf<UUID>()
  private val folders = object : ClosingFolderAccess {
    override fun getRequired(tenantId: UUID, closingFolderId: UUID) = ClosingFolderAccessView(closingFolderId,tenantId,
      if (closingFolderId in archived) ClosingFolderAccessStatus.ARCHIVED else ClosingFolderAccessStatus.DRAFT)
    override fun lockRequired(tenantId: UUID, closingFolderId: UUID) = getRequired(tenantId,closingFolderId)
  }
  private val simulator = object : MissionSimulationAccess {
    override fun currentGrant() = SimulationGrant(UUID.randomUUID(),"a".repeat(64))
    override fun inspect(grant: SimulationGrant): SimulationEvidence = error("shared receipts are in the mission store")
    override fun simulate(input: MappingInferenceInput, grant: SimulationGrant, dispatch: (() -> Boolean) -> Boolean): MappingInferenceAttempt {
      beforeDispatch()
      check(dispatch { true })
      sends++
      duringInvocation()
      return MappingInferenceAttempt(simulatorResult, MappingInferenceSource.SIMULATOR, grant.trialId)
    }
  }
  private fun actor(tenant: UUID, role: String = "ACCOUNTANT") = TenantAccessContext(UUID.randomUUID(),"synthetic",tenant,setOf(role))
  private fun service(actor: TenantAccessContext) = AgentMissionService(store, TenantAccessResolver { actor }, folders, mapping,
    simulator, clock, Duration.ofMinutes(15), true, coordination)
  private fun decision(v: MissionView, action: ReviewAction, target: String? = null) = MissionDecision(action,
    v.mission.revision, v.mission.proposal!!.id, requireNotNull(v.mission.proposal).version, target)

  @Test fun `two positive tenants keep separate decisions after restart and reject cross reads and writes`() {
    val a = actor(tenantA); val b = actor(tenantB); val id = UUID.randomUUID(); val second = UUID.randomUUID()
    val proposal = service(a).start(folderA,"1000",id)
    val command = decision(proposal,ReviewAction.CORRECT,"T2")
    val applied = service(a).decide(folderA,"1000",id,command)
    val other = service(b).start(folderB,"1000",second)
    val rejected = service(b).decide(folderB,"1000",second,decision(other,ReviewAction.REJECT))
    val replacement = service(a)
    replacement.reconcile(true)
    archived.add(folderA)
    assertThat(replacement.get(folderA,"1000",id)).isEqualTo(applied)
    assertThat(replacement.start(folderA,"1000",id)).isEqualTo(applied)
    assertThatThrownBy { replacement.start(folderA,"1000",UUID.randomUUID()) }
      .isInstanceOfSatisfying(ResponseStatusException::class.java) { assertThat(it.statusCode.value()).isEqualTo(409) }
    assertThat(replacement.decide(folderA,"1000",id,command)).isEqualTo(applied)
    assertThat(service(b).get(folderB,"1000",second)).isEqualTo(rejected)
    assertThat(applied.mission.receipt!!.appliedTarget).isEqualTo("T2")
    assertThat(rejected.mission.receipt!!.mappingId).isNull()
    assertThat(assignments.keys).containsExactly(tenantA to folderA)
    fun notFound(read: () -> Any) {
      assertThatThrownBy { read() }.isInstanceOfSatisfying(ResponseStatusException::class.java) {
        assertThat(it.statusCode.value()).isEqualTo(404)
      }
    }
    notFound { service(b).list(folderA,"1000") }
    notFound { service(a).list(folderB,"1000") }
    notFound { service(b).get(folderA,"1000",id) }
    notFound { service(a).get(folderB,"1000",second) }
    notFound { service(a).get(folderA,"1000",second) }
    notFound { service(b).get(folderB,"1000",id) }
    assertThatThrownBy { service(actor(tenantA,"REVIEWER")).get(folderA,"1000",id) }
      .isInstanceOf(AccessDeniedException::class.java)
    assertThatThrownBy { service(a).decide(folderB,"1000",second,command) }.isInstanceOf(ResponseStatusException::class.java)
    assertThatThrownBy { service(actor(tenantA,"REVIEWER")).decide(folderA,"1000",id,command) }.isInstanceOf(AccessDeniedException::class.java)
    assertThat(service(a).list(folderA,"1000")).containsExactly(applied)
    assertThat(service(b).list(folderB,"1000")).containsExactly(rejected)
    assertThat(sends).isEqualTo(2)
  }

  @Test fun `unavailable simulator closes one bounded attempt and recovery requires a new mission`() {
    val accountant = actor(tenantA)
    val id = UUID.randomUUID()
    simulatorResult = MappingInferenceResult.Unavailable
    val failure = service(accountant).start(folderA,"1000",id)
    val mission = failure.mission
    assertThat(mission.status).isEqualTo(MissionStatus.UNAVAILABLE)
    assertThat(failure.history.map { it.action }).containsExactly("STARTED", "READ_FREE_ACCOUNT_V1",
      "READ_TARGET_CATALOG_V1", "SIMULATOR_RESERVED", "SIMULATOR_UNAVAILABLE")
    assertThat(mission.reads).isEqualTo(2).isEqualTo(mission.maxReads)
    assertThat(mission.attempts).isOne().isEqualTo(mission.maxAttempts)
    assertThat(mission.externalSpentUsd).isZero().isEqualTo(mission.externalBudgetUsd)
    assertThat(mission.deadline).isEqualTo(mission.startedAt.plusSeconds(900))
    assertThat(mission.proposal).isNull()
    assertThat(mission.receipt).isNull()
    assertThat(evidence[id]).isEqualTo(SimulationEvidence.RECEIPT)
    assertThat(sends).isOne()

    simulatorResult = MappingInferenceResult.Suggestion("T1")
    val replacement = service(accountant)
    replacement.reconcile(true)
    assertThat(replacement.start(folderA,"1000",id)).isEqualTo(failure)
    assertThat(sends).isOne()
    val recovered = replacement.start(folderA,"1000",UUID.randomUUID()).mission
    assertThat(recovered.status).isEqualTo(MissionStatus.WAITING)
    assertThat(recovered.trialId).isNotNull().isNotEqualTo(mission.trialId)
    assertThat(replacement.get(folderA,"1000",id)).isEqualTo(failure)
    assertThat(sends).isEqualTo(2)
    assertThat(assignments).isEmpty()
  }

  @Test fun `startup during consumed invocation and duplicate launch leave live owner alone`() {
    val a = actor(tenantA); val id = UUID.randomUUID()
    val entered = CountDownLatch(1); val release = CountDownLatch(1)
    duringInvocation = { entered.countDown(); check(release.await(10,TimeUnit.SECONDS)) }
    val executor = Executors.newSingleThreadExecutor()
    try {
      val future = executor.submit<MissionView> { service(a).start(folderA,"1000",id) }
      check(entered.await(10,TimeUnit.SECONDS))
      val next = service(a)
      next.reconcile(true)
      assertThat(next.start(folderA,"1000",id).mission.status).isEqualTo(MissionStatus.RUNNING)
      clock.time = clock.time.plusSeconds(901)
      assertThatThrownBy { next.start(folderA,"1000",UUID.randomUUID()) }
        .isInstanceOfSatisfying(ResponseStatusException::class.java) { assertThat(it.statusCode.value()).isEqualTo(409) }
      next.reconcile(false)
      assertThat(next.get(folderA,"1000",id).mission.status).isEqualTo(MissionStatus.RUNNING)
      release.countDown()
      assertThat(future.get(10,TimeUnit.SECONDS).mission.status).isEqualTo(MissionStatus.EXPIRED)
      assertThat(sends).isOne()
    } finally { release.countDown(); executor.shutdownNow() }
  }

  @Test fun `interruption before consumption leaves a closed unused grant`() {
    val a = actor(tenantA)
    val id = UUID.randomUUID()
    beforeDispatch = { error("worker stopped after reservation") }
    assertThatThrownBy { service(a).start(folderA,"1000",id) }.isInstanceOf(IllegalStateException::class.java)
    service(a).reconcile(true)
    assertThat(service(a).start(folderA,"1000",id).mission.status).isEqualTo(MissionStatus.INTERRUPTED)
    assertThat(sends).isZero()
  }

  @Test fun `durable transport receipt without a published proposal cannot authorize replay`() {
    val a = actor(tenantA)
    val id = UUID.randomUUID()
    afterReceipt = { error("worker stopped after durable receipt") }
    assertThatThrownBy { service(a).start(folderA,"1000",id) }.isInstanceOf(IllegalStateException::class.java)
    service(a).reconcile(true)
    val closed = service(a).start(folderA,"1000",id)
    assertThat(closed.mission.status).isEqualTo(MissionStatus.UNKNOWN_RESULT)
    assertThat(closed.history.last().action).isEqualTo("RECEIPT_WITHOUT_DURABLE_RESULT")
    assertThat(closed.mission.proposal).isNull()
    assertThat(sends).isOne()
  }

  @Test fun `lost consumption acknowledgement cannot dispatch or be replayed`() {
    val a = actor(tenantA); val id = UUID.randomUUID()
    afterCommit = { error("simulated commit acknowledgement loss") }
    assertThatThrownBy { service(a).start(folderA,"1000",id) }.isInstanceOf(IllegalStateException::class.java)
    val next = service(a)
    clock.time = clock.time.plusSeconds(901)
    val state = next.start(folderA,"1000",id)
    assertThat(state.mission.status).isEqualTo(MissionStatus.UNKNOWN_RESULT)
    next.reconcile(true)
    assertThat(next.start(folderA,"1000",id)).isEqualTo(state)
    assertThat(sends).isZero()
  }

  @Test fun `loss during final proposal validation fences publication and its event`() {
    val a = actor(tenantA)
    val id = UUID.randomUUID()
    duringProposal = { check(active.remove(tenantA to id, owner.get())) }
    val stale = service(a).start(folderA,"1000",id)
    assertThat(stale.mission.status).isEqualTo(MissionStatus.RUNNING)
    assertThat(stale.mission.proposal).isNull()
    assertThat(stale.history.map { it.action }).doesNotContain("AWAITING_DECISION")
    assertThat(evidence[id]).isEqualTo(SimulationEvidence.RECEIPT)
    service(a).reconcile(true)
    assertThat(service(a).start(folderA,"1000",id).mission.status).isEqualTo(MissionStatus.UNKNOWN_RESULT)
    assertThat(sends).isOne()
  }

  @Test fun `worker that lost its guard cannot publish a late result`() {
    val a = actor(tenantA)
    val id = UUID.randomUUID()
    duringInvocation = {
      check(active.remove(tenantA to id, owner.get()))
      service(a).reconcile(true)
    }
    val state = service(a).start(folderA,"1000",id)
    assertThat(state.mission.status).isEqualTo(MissionStatus.UNKNOWN_RESULT)
    assertThat(evidence[id]).isEqualTo(SimulationEvidence.CONSUMED)
    assertThat(service(a).start(folderA,"1000",id)).isEqualTo(state)
    assertThat(sends).isOne()
  }

  @Test fun `cancellation during dispatch rejects the late receipt and result`() {
    val a = actor(tenantA); val id = UUID.randomUUID()
    duringInvocation = {
      val current = service(a).get(folderA,"1000",id)
      service(a).decide(folderA,"1000",id,MissionDecision(ReviewAction.CANCEL,current.mission.revision,null,null))
    }
    assertThat(service(a).start(folderA,"1000",id).mission.status).isEqualTo(MissionStatus.CANCELLED)
    assertThat(evidence[id]).isEqualTo(SimulationEvidence.CONSUMED)
    assertThat(sends).isOne()
  }
}
