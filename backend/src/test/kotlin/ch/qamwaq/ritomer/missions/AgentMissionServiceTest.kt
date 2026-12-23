package ch.qamwaq.ritomer.missions

import ch.qamwaq.ritomer.ai.access.*
import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.identity.access.*
import ch.qamwaq.ritomer.mapping.access.*
import ch.qamwaq.ritomer.missions.application.*
import ch.qamwaq.ritomer.missions.domain.*
import ch.qamwaq.ritomer.missions.infrastructure.local.AgentMissionLocalConfiguration
import ch.qamwaq.ritomer.missions.infrastructure.local.CAMPAIGN_ROLE
import ch.qamwaq.ritomer.missions.infrastructure.local.CAMPAIGN_URL
import java.time.*
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import org.assertj.core.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.mock.env.MockEnvironment
import org.springframework.security.access.AccessDeniedException
import org.springframework.web.server.ResponseStatusException

class MemoryMissions(private val holdsGuard: (AgentMission) -> Boolean = { false }) : AgentMissionRepository {
  val rows = mutableMapOf<UUID, AgentMission>()
  val events = mutableMapOf<UUID, MutableList<MissionEvent>>()
  @Synchronized override fun <T:Any> transaction(work: () -> T) = work()
  @Synchronized override fun find(scope: MissionScope, id: UUID, lock: Boolean) = rows[id]?.takeIf { it.scope == scope }
  @Synchronized override fun list(scope: MissionScope) = rows.values.filter { it.scope == scope }.reversed()
  @Synchronized override fun open(tenantId: UUID) = rows.values.filter { it.scope.tenantId == tenantId && it.status.open() }
  @Synchronized override fun history(mission: AgentMission) = events[mission.id].orEmpty().filter { it.revision<=mission.revision }
  override fun hasGrant(tenantId: UUID, trialId: UUID) = rows.values.any { it.scope.tenantId == tenantId && it.trialId == trialId }
  override fun create(mission: AgentMission) = rows.putIfAbsent(mission.id, mission) == null
  override fun record(mission: AgentMission, event: MissionEvent, guardedPrevious: AgentMission?): Boolean {
    if (guardedPrevious != null && (rows[mission.id] != guardedPrevious || !holdsGuard(guardedPrevious))) return false
    rows[mission.id] = mission
    events.getOrPut(mission.id) { mutableListOf() }.add(event)
    return true
  }
}

class AgentMissionServiceTest {
  private val store = MemoryMissions()
  private val folder = M2_SYNTHETIC_FOLDER
  private val tenant = M2_SYNTHETIC_TENANT
  private val id = UUID.randomUUID()
  private var access = TenantAccessContext(UUID.randomUUID(),"synthetic", tenant, setOf("ACCOUNTANT"))
  private val grant = SimulationGrant(UUID.randomUUID(),"a".repeat(64))
  private var sends = 0
  private var afterWrite: () -> Unit = {}
  private var archived = false
  private var catalogHash = AgentMissionTools.M4_TAXONOMY_HASH
  private var afterSend: () -> Unit = {}
  private var duringProposal: () -> Unit = {}
  private var duringAccountRead: () -> Unit = {}
  private var duringCatalogRead: () -> Unit = {}
  private var evidence = SimulationEvidence.UNUSED
  private var free = true
  private var now = Instant.parse("2026-12-02T15:16:16Z")
  private val clock = object : Clock() {
    override fun instant() = now
    override fun getZone(): ZoneId = ZoneOffset.UTC
    override fun withZone(zone: ZoneId): Clock = Clock.fixed(now, zone)
  }
  private val sdk = object : MissionSimulationAccess {
    override fun currentGrant() = grant.takeIf { evidence == SimulationEvidence.UNUSED }
    override fun inspect(grant: SimulationGrant) = evidence
    override fun simulate(input: MappingInferenceInput, grant: SimulationGrant, dispatch: (() -> Boolean) -> Boolean): MappingInferenceAttempt {
      check(dispatch { true })
      sends++
      evidence = SimulationEvidence.CONSUMED
      afterSend()
      evidence = SimulationEvidence.RECEIPT
      return MappingInferenceAttempt(MappingInferenceResult.Suggestion("A"), MappingInferenceSource.SIMULATOR, grant.trialId)
    }
  }
  private val mapping = object : MappingMissionAccess {
    override fun applyToFreeAccount(access: TenantAccessContext, folder: UUID, account: String, target: String) =
      AppliedMissionMapping(UUID.randomUUID(), target).also { check(free); free = false; afterWrite() }
    override fun freeAccount(tenant: UUID, folder: UUID, account: String): MissionAccount? {
      duringAccountRead()
      return MissionAccount(account, "Local Bank CHF", 1).takeIf { free }
    }
    override fun catalog(): MissionCatalog {
      duringCatalogRead()
      return MissionCatalog(2, catalogHash, (1..24).map { MappingInferenceCandidate("A$it", "leaf $it") })
    }
    override fun proposal(folder: UUID, account: MissionAccount, catalog: MissionCatalog, target: String): MissionMappingProposal {
      duringProposal()
      return MissionMappingProposal(target,"Cash","a".repeat(64), listOf("ACCOUNT_LABEL","TARGET_TAXONOMY"))
    }
  }
  private val folders = object : ClosingFolderAccess {
    override fun getRequired(tenantId: UUID, closingFolderId: UUID) = ClosingFolderAccessView(closingFolderId, tenantId, if (archived) ClosingFolderAccessStatus.ARCHIVED else ClosingFolderAccessStatus.DRAFT)
    override fun lockRequired(tenantId: UUID, closingFolderId: UUID) = getRequired(tenantId, closingFolderId)
  }
  private val service = AgentMissionService(store, TenantAccessResolver { access }, folders, mapping, sdk, clock, Duration.ofMinutes(2))
  private fun start() = service.start(folder,"1000", id)
  private fun command(view: MissionView, action: ReviewAction) = MissionDecision(action, view.mission.revision, view.mission.proposal?.id, view.mission.proposal?.version)

  private val m4 = AgentMissionService(store, TenantAccessResolver { access }, folders, mapping, sdk, clock, Duration.ofMinutes(2), true)

  @Test fun `assignment on V12 and archived launches fail before creating any row`() {
    assertThatThrownBy { service.start(M4_SYNTHETIC_FOLDER, "1100", id) }.isInstanceOf(ResponseStatusException::class.java)
    archived = true
    assertThatThrownBy { m4.start(M4_SYNTHETIC_FOLDER, "1100", id) }.isInstanceOf(ResponseStatusException::class.java)
    assertThat(store.rows).isEmpty()
    assertThat(sends).isZero()
    assertThatThrownBy { service.start(UUID.randomUUID(), "1000", id) }.isInstanceOf(ResponseStatusException::class.java)
    assertThat(store.rows).isEmpty()
  }

  @Test fun `correction uses one admission instant and a different retry never changes the receipt`() {
    val v = m4.start(M4_SYNTHETIC_FOLDER, "1100", id)
    val c = command(v, ReviewAction.CORRECT).copy(targetCode = "A2")
    fun decide(d: MissionDecision) = m4.decide(M4_SYNTHETIC_FOLDER, "1100", id, d)
    listOf(c.copy(targetCode = "A"), c.copy(targetCode = "UNKNOWN"), c.copy(action = ReviewAction.AGREE, targetCode = null)).forEach {
      assertThatThrownBy { decide(it) }.isInstanceOf(ResponseStatusException::class.java)
    }
    for (invalid in listOf(c.copy(proposalId = null), c.copy(proposalVersion = null), c.copy(proposalVersion = 0))) {
      val failure = org.junit.jupiter.api.assertThrows<ResponseStatusException> { decide(invalid) }
      assertThat(failure.statusCode.value()).isEqualTo(400)
    }
    val mismatch = org.junit.jupiter.api.assertThrows<ResponseStatusException> { decide(c.copy(proposalVersion = 2)) }
    assertThat(mismatch.statusCode.value()).isEqualTo(409)
    val admitted = now
    afterWrite = { now = now.plusSeconds(180) }
    val saved = decide(c)
    val receipt = requireNotNull(saved.mission.receipt)
    assertThat(receipt.at).isEqualTo(admitted)
    assertThat(receipt.proposedTarget).isEqualTo("A")
    assertThat(receipt.correctedTarget).isEqualTo("A2")
    assertThat(receipt.appliedTarget).isEqualTo("A2")
    assertThat(receipt.mappingId).isNotNull()
    assertThat(saved.history.last().receipt).isEqualTo(receipt)
    assertThat(decide(c)).isEqualTo(saved)
    free = true // subsequent removal by the accountant
    assertThat(decide(c)).isEqualTo(saved)
    assertThatThrownBy { decide(c.copy(targetCode = "A3")) }.isInstanceOf(ResponseStatusException::class.java)
    assertThatThrownBy { decide(c.copy(action = ReviewAction.ACCEPT, targetCode = null)) }.isInstanceOf(ResponseStatusException::class.java)
    assertThat(free).isTrue()
    assertThat(sends).isOne()
  }

  @Test fun `accept derives the persisted proposal target and duplicate requests share one receipt`() {
    val v = m4.start(M4_SYNTHETIC_FOLDER, "2000", id)
    val d = command(v, ReviewAction.ACCEPT)
    val pool = Executors.newFixedThreadPool(2)
    try {
      val results = pool.invokeAll(List(2) { Callable { m4.decide(M4_SYNTHETIC_FOLDER, "2000", id, d) } }).map { it.get() }
      assertThat(results[0]).isEqualTo(results[1])
      assertThat(results[0].mission.receipt?.appliedTarget).isEqualTo(v.mission.proposal?.targetCode)
      assertThat(results[0].history.count { it.action == "ACCEPT" }).isOne()
    } finally { pool.shutdownNow() }
  }

  @Test fun `reject retains the exact proposal and leaves the account free`() {
    val v = m4.start(M4_SYNTHETIC_FOLDER, "3000", id)
    val result = m4.decide(M4_SYNTHETIC_FOLDER, "3000", id, command(v, ReviewAction.REJECT))
    assertThat(result.mission.receipt?.proposalId).isEqualTo(v.mission.proposal!!.id)
    assertThat(result.mission.receipt?.action).isEqualTo(ReviewAction.REJECT)
    assertThat(result.mission.receipt?.mappingId).isNull()
    assertThat(free).isTrue()
  }

  @Test fun `archive denies expired command before lazy transition but keeps history readable`() {
    val v = m4.start(M4_SYNTHETIC_FOLDER, "1100", id)
    now = v.mission.deadline
    archived = true
    assertThatThrownBy { m4.decide(M4_SYNTHETIC_FOLDER, "1100", id, command(v, ReviewAction.REJECT)) }
      .isInstanceOf(ResponseStatusException::class.java)
    assertThat(m4.get(M4_SYNTHETIC_FOLDER, "1100", id)).isEqualTo(v)
  }

  @Test fun `a changed taxonomy hash closes a stale proposal without an assignment`() {
    val v = m4.start(M4_SYNTHETIC_FOLDER, "1100", id)
    catalogHash = "b".repeat(64)
    assertThatThrownBy { m4.decide(M4_SYNTHETIC_FOLDER, "1100", id, command(v, ReviewAction.ACCEPT)) }
      .isInstanceOf(ResponseStatusException::class.java)
    assertThat(m4.get(M4_SYNTHETIC_FOLDER, "1100", id).mission.status).isEqualTo(MissionStatus.STALE)
    assertThat(free).isTrue()
  }

  @Test fun `two reads one immutable proposal and concurrent decisions have one winner`() {
    val pool = Executors.newFixedThreadPool(2)
    try {
      val starts = pool.invokeAll(List(2) { Callable { start() } }).map { it.get() }
      assertThat(starts.map { it.mission.id }.distinct()).containsExactly(id)
      val v = service.get(folder,"1000", id)
      assertThat(v.history.map { it.action }).containsExactly("STARTED","READ_FREE_ACCOUNT_V1","READ_TARGET_CATALOG_V1","SIMULATOR_RESERVED","AWAITING_DECISION")
      assertThat(v.mission.reads).isEqualTo(2)
      assertThat(v.mission.attempts).isOne()
      val results = pool.invokeAll(listOf(ReviewAction.AGREE, ReviewAction.REJECT).map { action ->
        Callable { runCatching { service.decide(folder,"1000", id, command(v, action)) }.getOrNull() }
      }).mapNotNull { it.get() }
      assertThat(results).hasSize(1)
      val winner = results.single()
      val replay = if (winner.mission.status == MissionStatus.AGREED) ReviewAction.AGREE else ReviewAction.REJECT
      assertThat(service.decide(folder,"1000", id, command(v, replay))).isEqualTo(winner)
      assertThat(winner.history.last().actorId).isEqualTo(access.actorUserId)
      assertThat(winner.history.last().proposalId).isEqualTo(v.mission.proposal!!.id)
      assertThat(winner.history.last().proposalVersion).isEqualTo(1)
      assertThat(sends).isOne()
    } finally { pool.shutdownNow() }
  }

  @Test fun `decision binds current actor role tenant and proposal then detects manual edit`() {
    val v = start()
    val decision = command(v, ReviewAction.AGREE)
    listOf(decision.copy(proposalVersion = 2), decision.copy(proposalId = UUID.randomUUID()), decision.copy(revision = 1)).forEach {
      assertThatThrownBy { service.decide(folder,"1000", id, it) }.isInstanceOf(ResponseStatusException::class.java)
    }
    val original = access
    access = original.copy(actorUserId = UUID.randomUUID())
    assertThatThrownBy { service.decide(folder,"1000", id, decision) }.isInstanceOf(ResponseStatusException::class.java)
    access = original.copy(tenantId = UUID.randomUUID())
    assertThatThrownBy { service.get(folder,"1000", id) }.isInstanceOf(ResponseStatusException::class.java)
    access = original.copy(effectiveRoles = setOf("REVIEWER"))
    assertThatThrownBy { service.decide(folder,"1000", id, decision) }.isInstanceOf(AccessDeniedException::class.java)
    access = original
    free = false
    assertThatThrownBy { service.decide(folder,"1000", id, decision) }.isInstanceOf(ResponseStatusException::class.java)
    assertThat(service.get(folder,"1000", id).mission.status).isEqualTo(MissionStatus.STALE)
  }

  @Test fun `cancellation of a dispatched request retains uncertainty and discards its late reply`() {
    afterSend = {
      val running = service.get(folder,"1000", id)
      val cancelled = service.decide(folder,"1000", id, command(running, ReviewAction.CANCEL))
      assertThat(cancelled.history.last().action).isEqualTo("CANCELLED_CONSUMED_NO_RECEIPT")
    }
    val final = start()
    assertThat(final.mission.status).isEqualTo(MissionStatus.CANCELLED)
    assertThat(final.mission.proposal).isNull()
    assertThat(final.history.count { it.action.startsWith("CANCELLED") }).isOne()
    assertThat(sends).isOne()
  }

  @Test fun `waiting cancellation rejects a proposition whose account was manually mapped`() {
    val waiting = start()
    free = false
    assertThatThrownBy { service.decide(folder, "1000", id, command(waiting, ReviewAction.CANCEL)) }
      .isInstanceOf(ResponseStatusException::class.java)
    val stale = service.get(folder, "1000", id)
    assertThat(stale.mission.status).isEqualTo(MissionStatus.STALE)
    assertThat(stale.history.last().proposalId).isEqualTo(waiting.mission.proposal!!.id)
    assertThat(stale.history.none { it.action == "CANCELLED" }).isTrue()
  }

  @Test fun `deadline during final validation discards the result before publishing a proposal`() {
    val deadline = now.plusSeconds(120)
    duringProposal = { now = deadline }
    val final = start()
    assertThat(final.mission.status).isEqualTo(MissionStatus.EXPIRED)
    assertThat(final.mission.proposal).isNull()
    assertThat(final.history.last().at).isEqualTo(deadline)
    assertThat(final.history.last().action).isEqualTo("EXPIRED_RECEIPT_WITHOUT_DURABLE_RESULT")
    assertThat(final.history.none { it.action == "AWAITING_DECISION" }).isTrue()
    assertThat(sends).isOne()
  }

  @Test fun `account read reaching the deadline remains counted and prevents the catalog read`() {
    duringAccountRead = { now = now.plusSeconds(120) }
    duringCatalogRead = { error("Second tool must not run") }
    val expired = start()
    assertThat(expired.mission.status).isEqualTo(MissionStatus.EXPIRED)
    assertThat(expired.mission.reads).isEqualTo(1)
    assertThat(expired.history.map { it.action }).containsExactly("STARTED", AgentMissionTools.ACCOUNT, "EXPIRED")
    assertThat(expired.history[1].at).isBefore(expired.mission.deadline)
    assertThat(expired.mission.attempts).isZero()
    assertThat(sends).isZero()
  }

  @Test fun `catalog read reaching the deadline remains counted and prevents inference`() {
    duringCatalogRead = { now = now.plusSeconds(120) }
    val expired = start()
    assertThat(expired.mission.status).isEqualTo(MissionStatus.EXPIRED)
    assertThat(expired.mission.reads).isEqualTo(2)
    assertThat(expired.history.map { it.action }).containsExactly("STARTED", AgentMissionTools.ACCOUNT, AgentMissionTools.CATALOG, "EXPIRED")
    assertThat(expired.history[2].at).isBefore(expired.mission.deadline)
    assertThat(expired.mission.attempts).isZero()
    assertThat(sends).isZero()
  }

  @Test fun `expiry during a dispatched request prevents publishing its late proposal`() {
    afterSend = { now = now.plusSeconds(121); service.reconcile(false) }
    val final = start()
    assertThat(final.mission.status).isEqualTo(MissionStatus.EXPIRED)
    assertThat(final.mission.proposal).isNull()
    assertThat(final.history.last().action).isEqualTo("EXPIRED_CONSUMED_NO_RECEIPT")
    assertThat(sends).isOne()
  }

  @Test fun `persisted waiting survives restart then expires without a browser`() {
    val v = start()
    service.reconcile(true)
    assertThat(start()).isEqualTo(v)
    now = v.mission.deadline
    service.reconcile(false)
    service.reconcile(true)
    assertThat(service.get(folder,"1000", id).history.map { it.action }.takeLast(2)).containsExactly("AWAITING_DECISION","EXPIRED")
    assertThatThrownBy { service.decide(folder,"1000", id, command(v, ReviewAction.AGREE)) }.isInstanceOf(ResponseStatusException::class.java)
    assertThat(sends).isOne()
  }

  @Test fun `cancel and replay preserve the proposal and zero budget remaining for inference`() {
    val v = start()
    val cancel = command(v, ReviewAction.CANCEL)
    val cancelled = service.decide(folder,"1000", id, cancel)
    assertThat(service.decide(folder,"1000", id, cancel)).isEqualTo(cancelled)
    val next = service.start(folder,"1000", UUID.randomUUID())
    assertThat(next.mission.status).isEqualTo(MissionStatus.UNAVAILABLE)
    assertThat(sends).isOne()
  }

  @Test fun `all interrupted dispatch boundaries are terminal without resubmission`() {
    val s = MissionScope(tenant, folder, access.actorUserId,"1000")
    for (observed in SimulationEvidence.entries) {
      evidence = observed
      val m = AgentMission(UUID.randomUUID(), s, now, now.plusSeconds(120), trialId = grant.trialId, requestSha256 = grant.requestSha256, attempts = 1)
      store.create(m)
      service.reconcile(true)
      service.reconcile(true)
      val v = service.get(folder,"1000", m.id)
      assertThat(v.mission.status).isEqualTo(if (observed == SimulationEvidence.UNUSED) MissionStatus.INTERRUPTED else MissionStatus.UNKNOWN_RESULT)
      assertThat(v.history).hasSize(1)
      assertThat(v.mission.proposal).isNull()
    }
    assertThat(sends).isZero()
  }

  @Test fun `combined activation requires its own target all closing capabilities and the local simulator`() {
    val target = ch.qamwaq.ritomer.shared.application.LocalClosingMigrations
    fun environment() = MockEnvironment().apply {
      setActiveProfiles("local")
      setProperty(target.COMBINED,"true")
      setProperty("ritomer.journal.enabled","true")
      setProperty("ritomer.missions.enabled","true")
      setProperty("ritomer.journal.disposable-jdbc-url",target.URL)
      setProperty("spring.datasource.url",target.URL)
      setProperty("spring.datasource.username",target.ROLE)
      setProperty("ritomer.security.session.enabled","true")
      setProperty("ritomer.ai.mapping-local-inference.enabled","true")
      setProperty("ritomer.ai.mapping-local-inference.port",target.SIMULATOR_PORT.toString())
      (target.capabilities.keys + listOf("journal.posting-commands", "portfolio", "activity")).forEach { setProperty("ritomer.$it.enabled","true") }
    }
    val plan = org.flywaydb.core.Flyway.configure()
    AgentMissionLocalConfiguration(environment()).missionMigrationLocations().customize(plan)
    assertThat(plan.locations.map { it.descriptor }).containsExactlyInAnyOrderElementsOf(target.combinedLocations.keys)
    assertThat(target.combinedLocations.values.flatten().sorted()).containsExactlyElementsOf((1..28).toList())
    for ((property, invalid) in mapOf(
      target.COMBINED to "false", "ritomer.journal.enabled" to "false", "spring.datasource.url" to CAMPAIGN_URL,
      "ritomer.journal.disposable-jdbc-url" to CAMPAIGN_URL, "spring.datasource.username" to CAMPAIGN_ROLE,
      "ritomer.closing-review.enabled" to "false", "ritomer.security.session.enabled" to "false",
      "ritomer.ai.mapping-local-inference.real-enabled" to "true", "ritomer.ai.mapping-local-inference.port" to "18048",
      "spring.flyway.url" to target.URL, "K_SERVICE" to "wrong-environment"
    )) {
      assertThatThrownBy { AgentMissionLocalConfiguration(environment().withProperty(property,invalid)) }
        .describedAs(property).isInstanceOf(IllegalArgumentException::class.java)
    }
  }

  @Test fun `local activation rejects other targets secondary credentials and real mode before migration`() {
    fun environment() = MockEnvironment().withProperty("spring.datasource.url", CAMPAIGN_URL)
      .withProperty("spring.datasource.username", CAMPAIGN_ROLE).withProperty("ritomer.security.session.enabled","true")
      .withProperty("ritomer.ai.mapping-local-inference.enabled","true").also { it.setActiveProfiles("local") }
    val config = AgentMissionLocalConfiguration(environment().withProperty("ritomer.missions.demo-duration", "PT2M"))
    val historical = config.missionService(store, TenantAccessResolver { access }, folders, mapping, sdk)
    val refused = org.junit.jupiter.api.assertThrows<ResponseStatusException> { historical.start(M4_SYNTHETIC_FOLDER, "1100", id) }
    assertThat(refused.statusCode.value()).isEqualTo(404)
    assertThat(store.rows).isEmpty()
    val source = org.mockito.Mockito.mock(javax.sql.DataSource::class.java)
    val alternate = org.mockito.Mockito.mock(javax.sql.DataSource::class.java)
    val beans = org.springframework.beans.factory.support.DefaultListableBeanFactory()
    beans.registerSingleton("applicationDataSource", source)
    val flywayConfig = org.flywaydb.core.Flyway.configure().dataSource(alternate)
    config.missionMigrationLocations().customize(flywayConfig)
    assertThat(flywayConfig.locations.map { it.descriptor }).containsExactlyInAnyOrder("classpath:db/migration","classpath:db/m3-local")
    val flyway = flywayConfig.load()
    beans.registerSingleton("flyway", flyway)
    assertThatThrownBy { config.missionMigration(source, beans).migrate(flyway) }.isInstanceOf(IllegalArgumentException::class.java)
    beans.registerSingleton("secondDataSource", alternate)
    assertThatThrownBy { config.missionMigration(alternate, beans).migrate(flyway) }.isInstanceOf(IllegalArgumentException::class.java)
    org.mockito.Mockito.verify(alternate, org.mockito.Mockito.never()).connection
    org.mockito.Mockito.verify(source, org.mockito.Mockito.never()).connection
    // An exact pair must reach runtime target verification. No PostgreSQL connection is opened.
    val single = org.springframework.beans.factory.support.DefaultListableBeanFactory()
    single.registerSingleton("applicationDataSource", alternate)
    single.registerSingleton("flyway", flyway)
    val reachedTargetCheck = java.sql.SQLException("synthetic data source reached")
    org.mockito.Mockito.`when`(alternate.connection).thenThrow(reachedTargetCheck)
    assertThatThrownBy { config.missionMigration(alternate, single).migrate(flyway) }.isSameAs(reachedTargetCheck)
    listOf("spring.datasource.url" to "jdbc:postgresql://localhost/ritomer", "spring.flyway.url" to CAMPAIGN_URL,
      "ritomer.ai.mapping-local-inference.real-enabled" to "true","K_SERVICE" to "synthetic").forEach { (key, value) ->
      assertThatThrownBy { AgentMissionLocalConfiguration.validate(environment().withProperty(key, value)) }.isInstanceOf(IllegalArgumentException::class.java)
    }
  }
}
