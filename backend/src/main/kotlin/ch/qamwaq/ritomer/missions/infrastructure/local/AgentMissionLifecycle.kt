package ch.qamwaq.ritomer.missions.infrastructure.local

import ch.qamwaq.ritomer.ai.access.MissionSimulationAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.access.MappingMissionAccess
import ch.qamwaq.ritomer.missions.application.*
import ch.qamwaq.ritomer.missions.infrastructure.persistence.JdbcAgentMissionRepository
import ch.qamwaq.ritomer.shared.application.LocalClosingMigrations
import ch.qamwaq.ritomer.shared.application.AuditTrail
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.beans.factory.SmartInitializingSingleton
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.boot.autoconfigure.flyway.FlywayConfigurationCustomizer
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization
import org.springframework.context.annotation.*
import org.springframework.core.env.Environment
import org.springframework.jdbc.datasource.DataSourceTransactionManager
import org.springframework.scheduling.annotation.EnableScheduling
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.transaction.support.TransactionTemplate
import java.nio.channels.FileChannel
import java.nio.file.LinkOption.NOFOLLOW_LINKS
import java.nio.file.Path
import java.nio.file.StandardOpenOption.CREATE
import java.nio.file.StandardOpenOption.WRITE
import java.time.Clock
import java.time.Duration
import javax.sql.DataSource

const val CAMPAIGN_URL = "jdbc:postgresql://127.0.0.1:15450/ritomer_m3_050"
const val CAMPAIGN_ROLE = "ritomer_m3_050"
private val historicalLocations = arrayOf("classpath:db/migration","classpath:db/m3-local")

// Validate the opt-in before singleton initialization, even when a required module was omitted.
@Configuration(proxyBeanMethods = false)
class CombinedMissionEnvironment {
  companion object {
    @Bean @JvmStatic
    fun combinedMissionPreflight(env: Environment) = org.springframework.beans.factory.config.BeanFactoryPostProcessor {
      val flags = listOf(LocalClosingMigrations.COMBINED, "ritomer.missions.enabled", "ritomer.journal.enabled")
      flags.forEach { key ->
        require(env.getProperty(key, "false") in setOf("true", "false")) { "Expected true or false for $key." }
      }
      if (env.getProperty(LocalClosingMigrations.COMBINED) == "true") {
        require(env.getProperty("ritomer.missions.enabled") == "true")
        AgentMissionLocalConfiguration.validate(env)
      }
    }
  }
}

@Configuration(proxyBeanMethods = false)
@Profile("local")
@ConditionalOnProperty(name = ["ritomer.missions.enabled"], havingValue = "true")
@EnableScheduling
class AgentMissionLocalConfiguration(private val env: Environment) {
  init { validate(env) }

  private val combined = env.getProperty(LocalClosingMigrations.COMBINED, Boolean::class.java, false)
  private val locations = if (combined) LocalClosingMigrations.combinedLocations.keys.toTypedArray() else historicalLocations
  private val campaignUrl = if (combined) LocalClosingMigrations.URL else CAMPAIGN_URL
  private val campaignRole = if (combined) LocalClosingMigrations.ROLE else CAMPAIGN_ROLE
  private val campaignPort = if (combined) LocalClosingMigrations.PORT else 15450

  /** Closing the channel (including on process death) relinquishes the OS lock. */
  @Bean(destroyMethod = "close") fun missionProcessLock(): FileChannel {
    val directory = Path.of(env.getRequiredProperty("ritomer.ai.mapping-local-inference.state-directory")).toRealPath()
    val expected = if (combined) LocalClosingMigrations.STATE_DIRECTORY else "C:/dev/ritomer/out/m3-050-campaign/m2"
    require(directory == Path.of(expected).toAbsolutePath().normalize())
    val channel = FileChannel.open(directory.resolve("backend.lock"), CREATE, WRITE, NOFOLLOW_LINKS)
    try {
      checkNotNull(channel.tryLock()) { "Another M3 process owns this campaign." }
      return channel
    } catch (error: Exception) {
      channel.close()
      throw error
    }
  }

  @Bean fun missionMigrationLocations() = FlywayConfigurationCustomizer { it.locations(*locations) }
  @DependsOn("missionProcessLock")
  @Bean fun missionMigration(source: DataSource, beans: org.springframework.beans.factory.ListableBeanFactory) = FlywayMigrationStrategy { flyway ->
    require(beans.getBeanNamesForType(DataSource::class.java, true, false).size == 1 &&
      beans.getBeanNamesForType(org.flywaydb.core.Flyway::class.java, true, false).size == 1) {
      "M3 requires exactly one application DataSource and one Flyway."
    }
    val config = flyway.configuration
    require(config.dataSource === source && config.locations.map { it.descriptor }.sorted() == locations.sorted() &&
      config.table == "flyway_schema_history" && (config.defaultSchema == null || config.defaultSchema == "public") &&
      config.schemas.all { it == "public" } && !config.isBaselineOnMigrate && config.isValidateOnMigrate &&
      !config.isOutOfOrder) { "M3 requires the application Flyway and public history." }
    source.connection.use { connection ->
      require(connection.metaData.url == campaignUrl && connection.metaData.userName == campaignRole)
      connection.createStatement().use { statement ->
        statement.executeQuery("""
          select current_database(),current_user,current_schema(),inet_server_port(),rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls, host(inet_server_addr())
          from pg_roles where rolname=current_user
        """).use { rows ->
          require(rows.next() && rows.getString(1) == campaignRole && rows.getString(2) == campaignRole &&
            rows.getString(3) =="public" && rows.getInt(4) == campaignPort && !rows.getBoolean(5) && rows.getString(6) == "127.0.0.1")
        }
      }
    }
    val versions = (1..(if (combined) 28 else 12)).map(Int::toString)
    fun verifyHistory(expected: List<String> = versions) {
      val applied = flyway.info().applied()
      check(applied.map { it.version?.version } == expected &&
        applied.all { it.type.name() == "SQL" && it.state == org.flywaydb.core.api.MigrationState.SUCCESS } &&
        applied.single { it.version.version == "12" }.script == "V12__agent_missions.sql") { "Incomplete local mission history." }
    }
    if (combined) {
      val info = flyway.info()
      check(info.all().map { it.version?.version } == versions) { "Unexpected combined migration plan." }
      val applied = info.applied()
      if (applied.isNotEmpty()) {
        val previous = applied.size == 27
        verifyHistory(if (previous) versions.dropLast(1) else versions)
        // validateOnMigrate verifies the applied checksums before allowing the single pending V28.
      }
    }
    flyway.migrate()
    verifyHistory()
  }

  @Bean @DependsOnDatabaseInitialization
  fun missionRepository(source: DataSource, manager: DataSourceTransactionManager, mapper: ObjectMapper, audit: AuditTrail): AgentMissionRepository {
    require(manager.dataSource === source)
    return JdbcAgentMissionRepository(source, TransactionTemplate(manager), mapper, audit, combined)
  }
  @Bean fun missionService(store: AgentMissionRepository, identity: TenantAccessResolver, folders: ClosingFolderAccess,
    mapping: MappingMissionAccess, sdk: MissionSimulationAccess) = AgentMissionService(store, identity, folders, mapping, sdk,
    Clock.systemUTC(), Duration.parse(env.getRequiredProperty("ritomer.missions.demo-duration")), combined)
  @Bean fun missionLifecycle(service: AgentMissionService) = AgentMissionLifecycle(service)

  companion object {
    fun validate(env: Environment) {
      val combined = env.getProperty(LocalClosingMigrations.COMBINED, Boolean::class.java, false)
      val journal = env.getProperty("ritomer.journal.enabled", Boolean::class.java, false)
      require(combined == journal) { "Missions and closing require explicit combined activation." }
      if (combined) {
        require(env.getProperty("ritomer.journal.disposable-jdbc-url") == LocalClosingMigrations.URL &&
          env.getProperty("ritomer.ai.mapping-local-inference.port", Int::class.java) == LocalClosingMigrations.SIMULATOR_PORT &&
          (LocalClosingMigrations.capabilities.keys + listOf("journal.posting-commands", "portfolio", "activity")).all { env.getProperty("ritomer.$it.enabled", Boolean::class.java, false) })
      }
      require(env.activeProfiles.toSet() == setOf("local") &&
        env.getProperty("spring.datasource.url") == (if (combined) LocalClosingMigrations.URL else CAMPAIGN_URL) &&
        env.getProperty("spring.datasource.username") == (if (combined) LocalClosingMigrations.ROLE else CAMPAIGN_ROLE) &&
        listOf("K_SERVICE","K_REVISION","CLOUD_RUN_JOB","spring.flyway.url","spring.flyway.user","spring.flyway.password").none(env::containsProperty) &&
        env.getProperty("spring.flyway.enabled","true") =="true" && env.getProperty("ritomer.security.session.enabled") =="true" &&
        env.getProperty("ritomer.ai.mapping-local-inference.enabled") =="true" &&
        env.getProperty("ritomer.ai.mapping-local-inference.real-enabled","false") =="false") { "M3 disposable local configuration required." }
    }
  }
}

class AgentMissionLifecycle(private val service: AgentMissionService) : SmartInitializingSingleton {
  override fun afterSingletonsInstantiated() = service.reconcile(startup = true)
  @Scheduled(fixedDelay = 1000) fun expire() = service.reconcile(startup = false)
}
