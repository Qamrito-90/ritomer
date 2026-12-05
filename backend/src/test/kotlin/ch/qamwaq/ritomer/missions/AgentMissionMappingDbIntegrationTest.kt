package ch.qamwaq.ritomer.missions

import ch.qamwaq.ritomer.ai.infrastructure.openai.OpenAiMappingSuggestionAdapter
import ch.qamwaq.ritomer.closing.access.JdbcClosingFolderAccess
import ch.qamwaq.ritomer.devtools.DemoSeedLocalService
import ch.qamwaq.ritomer.devtools.DemoSeedLocalDataset
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.imports.access.RepositoryBalanceImportAccess
import ch.qamwaq.ritomer.imports.infrastructure.persistence.JdbcBalanceImportRepository
import ch.qamwaq.ritomer.mapping.access.*
import ch.qamwaq.ritomer.mapping.application.*
import ch.qamwaq.ritomer.mapping.infrastructure.persistence.JdbcManualMappingRepository
import ch.qamwaq.ritomer.missions.application.AgentMissionService
import ch.qamwaq.ritomer.missions.domain.*
import ch.qamwaq.ritomer.missions.infrastructure.persistence.JdbcAgentMissionRepository
import ch.qamwaq.ritomer.shared.application.*
import ch.qamwaq.ritomer.shared.infrastructure.persistence.JdbcAuditTrail
import com.fasterxml.jackson.databind.SerializationFeature
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import org.flywaydb.core.Flyway
import org.springframework.core.env.MapPropertySource
import org.springframework.core.env.StandardEnvironment
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.jdbc.datasource.DataSourceTransactionManager
import org.springframework.jdbc.datasource.DriverManagerDataSource
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.server.ResponseStatusException
import java.time.Clock
import java.time.Duration
import java.util.UUID

/** Opt-in campaign probe. Invoked by the bound supervisor only. Never discovered by the ordinary test tasks. */
object AgentMissionMappingDbIntegrationTest {
  fun checkV12(clusterStartMs: Long) {
    val role = "ritomer_m4_v12"
    val source = DriverManagerDataSource("jdbc:postgresql://127.0.0.1:15471/$role?sslmode=disable&gssEncMode=disable&connectTimeout=3",
      role, requireNotNull(System.getenv("M4_PROBE_PASSWORD")))
    val jdbc = JdbcClient.create(source)
    check(jdbc.sql("""select current_database() = :role and current_user = :role and current_schema()='public'
      and inet_server_port()=15471 and host(inet_server_addr())='127.0.0.1'
      and floor(extract(epoch from pg_postmaster_start_time())*1000)::bigint=:start
      and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)
      and to_regclass('public.flyway_schema_history') is null from pg_roles where rolname=current_user""")
      .param("role",role).param("start",clusterStartMs).query(Boolean::class.java).single())
    val flyway = Flyway.configure().dataSource(source).locations("classpath:db/migration","classpath:db/m3-local").load()
    check(flyway.info().all().map { it.version.version } == (1..12).map(Int::toString))
    flyway.migrate()
    flyway.validate()
    val mapper = jacksonObjectMapper().findAndRegisterModules().disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
    val audit = JdbcAuditTrail(jdbc,mapper)
    val env = StandardEnvironment().apply {
      propertySources.addFirst(MapPropertySource("fixture",mapOf("ritomer.demo.seed.variant" to "m2-bank")))
    }
    val tx = TransactionTemplate(DataSourceTransactionManager(source))
    tx.executeWithoutResult { DemoSeedLocalService(jdbc,audit,env).seed() }
    val folders = JdbcClosingFolderAccess(jdbc)
    val imports = RepositoryBalanceImportAccess(JdbcBalanceImportRepository(jdbc,JdbcTemplate(source)))
    val rows = JdbcManualMappingRepository(jdbc)
    val catalog = ClasspathManualMappingTargetCatalog()
    val projection = DerivedManualMappingAccess(imports,rows,catalog)
    val manual = ManualMappingService(folders,projection,rows,catalog,audit) { AuditCorrelationContext("v12-compatibility") }
    val bridge = LocalMappingMissionAccess(folders,imports,projection,catalog,manual)
    val identity = TenantAccessResolver { TenantAccessContext(DemoSeedLocalDataset.userId,DemoSeedLocalDataset.userExternalSubject,
      M2_SYNTHETIC_TENANT,setOf("ACCOUNTANT")) }
    val sdk = OpenAiMappingSuggestionAdapter(18049, SimpleMeterRegistry(),"C:/dev/ritomer/out/ux96-m3-integrated/m2",false)
    fun service() = AgentMissionService(JdbcAgentMissionRepository(source,tx,mapper,audit,false),identity,folders,bridge,sdk,
      Clock.systemUTC(),Duration.ofMinutes(2),false)
    val id = UUID.randomUUID()
    check(runCatching { service().start(M4_SYNTHETIC_FOLDER,"1100",id) }.exceptionOrNull()
      .let { it is ResponseStatusException && it.statusCode.value() == 404 })
    check(jdbc.sql("select count(*) from agent_mission").query(Int::class.java).single() == 0)
    val started = service().start(M2_SYNTHETIC_FOLDER,"1000",id)
    check(started.mission.status == MissionStatus.UNAVAILABLE && started.mission.reads == 2 && started.mission.attempts == 0)
    check(service().get(M2_SYNTHETIC_FOLDER,"1000",id) == started)
    println("M4_V12_COMPATIBILITY_OK")
  }
}
