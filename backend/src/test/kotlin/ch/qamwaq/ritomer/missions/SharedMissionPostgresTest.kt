package ch.qamwaq.ritomer.missions

import ch.qamwaq.ritomer.ai.infrastructure.openai.SharedCorpusMissionSimulator
import ch.qamwaq.ritomer.closing.access.JdbcClosingFolderAccess
import ch.qamwaq.ritomer.devtools.SharedCloudOperations
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.access.*
import ch.qamwaq.ritomer.missions.application.AgentMissionService
import ch.qamwaq.ritomer.missions.domain.*
import ch.qamwaq.ritomer.missions.infrastructure.persistence.*
import ch.qamwaq.ritomer.shared.application.LocalClosingMigrations
import ch.qamwaq.ritomer.shared.infrastructure.persistence.JdbcAuditTrail
import com.fasterxml.jackson.databind.SerializationFeature
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import org.flywaydb.core.Flyway
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.jdbc.datasource.AbstractDataSource
import org.springframework.jdbc.datasource.DataSourceTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.sql.Connection
import java.sql.DriverManager
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID
import javax.sql.DataSource

/** Future authorized, fresh PostgreSQL 17 fixture only. No JUnit discovery, creation of databases, cleanup or network fallback. */
object SharedMissionPostgresTest {
  private const val database = "ritomer_m51_probe"
  private const val runtime = "ritomer_m51_probe_runtime"
  private const val owner = "ritomer_m51_probe_owner"
  private val json = jacksonObjectMapper().findAndRegisterModules().disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)

  @JvmStatic fun main(args: Array<String>) {
    check(args.isEmpty() && System.getenv("RITOMER_M51_PROBE_ENABLED") == "true")
    val run = UUID.fromString(System.getenv("RITOMER_M51_PROBE_RUN"))
    val oid = System.getenv("RITOMER_M51_PROBE_DATABASE_OID").toLong()
    val started = System.getenv("RITOMER_M51_PROBE_CLUSTER_START_MS").toLong()
    val admin = checkedSource(owner, run, oid, started)
    val service = checkedSource(runtime, run, oid, started)
    val jdbc = JdbcTemplate(admin)
    check(jdbc.queryForObject("select count(*) from pg_tables where schemaname='public'", Int::class.java) == 0)
    val locations = LocalClosingMigrations.combinedLocations.keys.toList() + "classpath:db/m5-internal"
    fun migrate(last: Int) {
      val flyway = Flyway.configure().dataSource(admin).locations(*locations.toTypedArray()).target(last.toString())
        .schemas("public").defaultSchema("public").createSchemas(false).cleanDisabled(true)
        .baselineOnMigrate(false).outOfOrder(false).validateOnMigrate(true).load()
      flyway.migrate()
      check(flyway.info().applied().map { it.version.version } == (1..last).map(Int::toString))
      if (last == 29) flyway.validate()
    }
    migrate(11)
    migrate(28)
    val tenant = UUID.randomUUID()
    val actor = UUID.randomUUID()
    val folder = UUID.randomUUID()
    val otherTenant = UUID.randomUUID()
    val otherFolder = UUID.randomUUID()
    fun seedFolder(t: UUID, f: UUID) {
      jdbc.update("insert into tenant(id,slug,legal_name) values(?,?,'Synthetic')",t,t.toString())
      jdbc.update("insert into closing_folder(id,tenant_id,name,period_start_on,period_end_on) values(?,?,'Synthetic','2026-01-01','2026-12-31')", f,t)
    }
    seedFolder(tenant, folder)
    seedFolder(otherTenant, otherFolder)
    jdbc.update("insert into app_user(id,external_subject) values(?,?)",actor,run.toString())
    jdbc.update("insert into closing_folder(id,tenant_id,name,period_start_on,period_end_on) values(?,?,'M4','2026-01-01','2026-12-31')",M4_SYNTHETIC_FOLDER,tenant)
    val now = Instant.now()
    val historical = repository(admin, null)
    val scope = MissionScope(tenant, M4_SYNTHETIC_FOLDER, actor,"1000")
    val proposal = Proposal(UUID.randomUUID(),1,"a".repeat(64),"Banque CHF","T","T",listOf("ACCOUNT_LABEL","TARGET_TAXONOMY"),1,2,"b".repeat(64))
    for (mode in DecisionMode.entries) historical.transaction {
      val m = AgentMission(UUID.randomUUID(),scope,now,now.plusSeconds(600),decisionMode=mode)
      check(historical.create(m))
      historical.record(m,MissionEvent(1,now,"STARTED",actor,null,null))
      val waiting = m.copy(revision=2,status=MissionStatus.WAITING,proposal=proposal)
      historical.record(waiting,MissionEvent(2,now,"AWAITING_DECISION",actor,proposal.id,1))
      val receipt = if (mode == DecisionMode.ASSIGNMENT) DecisionReceipt(ReviewAction.REJECT,2,proposal.id,1,
        proposal.fingerprint,"T",null,null,null,actor,now) else null
      val status = if (receipt == null) MissionStatus.AGREED else MissionStatus.REJECTED
      historical.record(waiting.copy(revision=3,status=status,receipt=receipt),
        MissionEvent(3,now,if(receipt==null) "AGREED" else "REJECT",actor,proposal.id,1,receipt))
    }
    fun historicalBytes() = jdbc.queryForList("""select m.snapshot::text as snapshot,e.revision,e.decision_receipt::text as receipt
      from agent_mission m join agent_mission_event e on (m.tenant_id,m.id)=(e.tenant_id,e.mission_id) order by m.id,e.revision""")
    val before = historicalBytes()
    check(before.size == 6 && before.count { it["receipt"] != null } == 1)
    migrate(29)
    check(before == historicalBytes())
    // A V28 folder with real decision history must never enter the shared reconciliation set.
    admin.connection.use { connection ->
      val rejected = try {
        connection.prepareStatement("insert into m5_mission_folder values('A',?,?)").use {
          it.setObject(1, tenant); it.setObject(2, M4_SYNTHETIC_FOLDER); it.executeUpdate()
        }
        false
      } catch (failure: java.sql.SQLException) { failure.sqlState == "23514" }
      check(rejected)
    }
    jdbc.update("insert into m5_mission_folder values('A',?,?),('B',?,?)",tenant,folder,otherTenant,otherFolder)
    // Scratch cluster grants mirror the candidate matrix. Cloud effective ACLs need separate observation.
    for ((table, privileges) in SharedCloudOperations.m5Grants) {
      if (privileges.isNotEmpty()) jdbc.execute("grant $privileges on table public.$table to $runtime")
    }
    val runtimeJdbc = JdbcTemplate(service)
    check(runtimeJdbc.queryForObject("select has_sequence_privilege(current_user,\'public.workpaper_basis_record_record_no_seq\',\'USAGE,SELECT,UPDATE\')", Boolean::class.java) == false)
    for ((table, allowed) in SharedCloudOperations.m5Grants + mapOf("flyway_schema_history" to "", "document_current_linked" to "")) {
      for (privilege in listOf("SELECT","INSERT","UPDATE","DELETE","TRUNCATE","REFERENCES","TRIGGER","MAINTAIN")) {
        check(runtimeJdbc.queryForObject("select has_table_privilege(current_user,?,?)",Boolean::class.java,"public.$table",privilege) ==
          (privilege in allowed.split(", ")))
      }
    }
    check(runtimeJdbc.queryForObject("select has_schema_privilege(current_user,'public','CREATE')",Boolean::class.java) == false)
    val nextGuard = java.util.concurrent.atomic.AtomicBoolean()
    val capturedGuard = java.util.concurrent.atomic.AtomicReference<Connection>()
    val capturedSource = object : DataSource by service {
      override fun getConnection(): Connection = service.connection.also {
        if (nextGuard.compareAndSet(true,false)) capturedGuard.set(it)
      }
    }
    val a = JdbcSharedMissionCoordination(capturedSource)
    val b = JdbcSharedMissionCoordination(service)
    check(a.contains(tenant,folder) && b.contains(otherTenant,otherFolder) && !b.contains(tenant,otherFolder))
    val store = repository(capturedSource, a)
    val successorStore = repository(service, b)
    val actualScope = MissionScope(tenant,folder,actor,"1000")
    val id = UUID.randomUUID()
    val active = AgentMission(id,actualScope,now,now.plusSeconds(900),decisionMode=DecisionMode.ASSIGNMENT)
    val bound = active.copy(revision=2,trialId=UUID.randomUUID(),attempts=1,reads=2,requestSha256="c".repeat(64))
    val noTools = object : MappingMissionAccess {
      override fun freeAccount(tenant: UUID,folder: UUID,account: String): MissionAccount? = error("Unexpected redispatch")
      override fun catalog(): MissionCatalog = error("Unexpected redispatch")
      override fun proposal(folder: UUID, account: MissionAccount,catalog: MissionCatalog,target: String): MissionMappingProposal? = error("Unexpected redispatch")
      override fun applyToFreeAccount(access: TenantAccessContext,folder: UUID,account: String,target: String): AppliedMissionMapping = error("Unexpected assignment")
    }
    val successor = AgentMissionService(successorStore,TenantAccessResolver { TenantAccessContext(actor,"probe",tenant,setOf("ACCOUNTANT")) },
      JdbcClosingFolderAccess(JdbcClient.create(service)),noTools,SharedCorpusMissionSimulator(),Clock.systemUTC(),Duration.ofMinutes(15),true,b)
    nextGuard.set(true)
    check(a.guarded(tenant,id) {
      store.transaction { check(store.create(active)); store.record(active,MissionEvent(1,now,"STARTED",actor,null,null)) }
      store.transaction { check(store.record(bound,MissionEvent(2,now,"SIMULATOR_RESERVED",actor,null,null),active)) }
      val rollback = IllegalStateException("controlled rollback")
      try {
        store.transaction<Unit> { check(a.consume(bound)); throw rollback }
      } catch (failure: IllegalStateException) { check(failure === rollback) }
      check(b.evidence(bound) == ch.qamwaq.ritomer.ai.access.SimulationEvidence.UNUSED)
      store.transaction { check(a.consume(bound)) }
      check(b.evidence(bound) == ch.qamwaq.ritomer.ai.access.SimulationEvidence.CONSUMED)
      check(b.guarded(tenant,id) { true } == null)
      check(b.guarded(otherTenant,UUID.randomUUID()) { true } == true)
      successor.reconcile(true)
      check(successor.start(folder,"1000",id).mission == bound.copy(startedAt=store.find(actualScope,id)!!.startedAt,
        deadline=store.find(actualScope,id)!!.deadline))
      // Drop only this fixture's physical guard connection while the old worker still has its PID.
      capturedGuard.get().close()
      check(b.guarded(tenant,id) {
        val late = bound.copy(revision=3,status=MissionStatus.WAITING,proposal=proposal)
        val event = MissionEvent(3,now,"AWAITING_DECISION",null,proposal.id,proposal.version)
        check(!store.transaction { store.record(late,event,bound) })
        check(store.history(bound).size == 2 && store.find(actualScope,id)?.revision == 2)
        !a.owns(bound) && !a.consume(bound) && !a.receive(bound,"SUGGESTION")
      } == true)
      successor.reconcile(true)
      check(!a.receive(bound,"SUGGESTION"))
      true
    } == true)
    successor.reconcile(false)
    val closed = successor.get(folder,"1000",id)
    check(closed.mission.status == MissionStatus.UNKNOWN_RESULT)
    successor.reconcile(true)
    check(successor.start(folder,"1000",id) == closed)
    check(b.guarded(tenant,id) { successorStore.transaction { !b.consume(bound) && !b.receive(bound,"SUGGESTION") } } == true)
    println("M51_POSTGRES_PROBE_PASS")
  }

  private fun repository(source: DataSource, guard: JdbcSharedMissionCoordination?) = JdbcAgentMissionRepository(source,
    TransactionTemplate(DataSourceTransactionManager(source)),json,JdbcAuditTrail(JdbcClient.create(source),json),true,guard)

  private fun checkedSource(role: String, run: UUID, oid: Long, started: Long) = object : AbstractDataSource() {
    override fun getConnection(): Connection {
      val key = if (role == owner) "RITOMER_M51_PROBE_OWNER_PASSWORD" else "RITOMER_M51_PROBE_RUNTIME_PASSWORD"
      val connection = DriverManager.getConnection("jdbc:postgresql://127.0.0.1:15453/$database?sslmode=disable&gssEncMode=disable&connectTimeout=3&socketTimeout=15",
        role,requireNotNull(System.getenv(key)))
      try {
        connection.prepareStatement("""select current_database()=? and current_user=? and current_schema()='public'
          and host(inet_server_addr())='127.0.0.1' and inet_server_port()=15453 and current_setting('server_version_num')::int between 170000 and 179999
          and d.oid::bigint=? and shobj_description(d.oid,'pg_database')=?
          and floor(extract(epoch from pg_postmaster_start_time())*1000)::bigint=?
          and not (r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls)
          from pg_database d join pg_roles r on r.rolname=current_user where d.datname=current_database()""").use { s ->
          s.setString(1,database); s.setString(2,role); s.setLong(3,oid); s.setString(4,"M51_DISPOSABLE:$run"); s.setLong(5,started)
          s.executeQuery().use { rs -> check(rs.next() && rs.getBoolean(1) && !rs.next()) }
        }
        connection.createStatement().use { it.execute("set statement_timeout='8s'"); it.execute("set lock_timeout='3s'") }
        return connection
      } catch (failure: Throwable) { connection.close(); throw failure }
    }
    override fun getConnection(username: String,password: String): Connection = error("Alternate credentials refused")
  }
}
