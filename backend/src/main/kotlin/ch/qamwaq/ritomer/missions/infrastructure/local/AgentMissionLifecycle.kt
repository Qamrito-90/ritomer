package ch.qamwaq.ritomer.missions.infrastructure.local

import ch.qamwaq.ritomer.ai.access.MissionSimulationAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.access.MappingMissionAccess
import ch.qamwaq.ritomer.missions.application.*
import ch.qamwaq.ritomer.missions.infrastructure.persistence.JdbcAgentMissionRepository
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
private val locations = arrayOf("classpath:db/migration","classpath:db/m3-local")

@Configuration(proxyBeanMethods = false)
@Profile("local")
@ConditionalOnProperty(name = ["ritomer.missions.enabled"], havingValue = "true")
@EnableScheduling
class AgentMissionLocalConfiguration(private val env: Environment) {
  init { validate(env) }

  /** Closing the channel (including on process death) relinquishes the OS lock. */
  @Bean(destroyMethod = "close") fun missionProcessLock(): FileChannel {
    val directory = Path.of(env.getRequiredProperty("ritomer.ai.mapping-local-inference.state-directory")).toRealPath()
    require(directory == Path.of("C:/dev/ritomer/out/m3-050-campaign/m2").toAbsolutePath().normalize())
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
      require(connection.metaData.url == CAMPAIGN_URL && connection.metaData.userName == CAMPAIGN_ROLE)
      connection.createStatement().use { statement ->
        statement.executeQuery("""
          select current_database(),current_user,current_schema(),inet_server_port(),rolsuper or rolcreatedb or rolcreaterole
          from pg_roles where rolname=current_user
        """).use { rows ->
          require(rows.next() && rows.getString(1) =="ritomer_m3_050" && rows.getString(2) == CAMPAIGN_ROLE &&
            rows.getString(3) =="public" && rows.getInt(4) == 15450 && !rows.getBoolean(5))
        }
      }
    }
    flyway.migrate()
    val applied = flyway.info().applied()
    check(applied.map { it.version?.version } == (1..12).map(Int::toString) &&
      applied.all { it.type.name() == "SQL" && it.state == org.flywaydb.core.api.MigrationState.SUCCESS } &&
      applied.last().script == "V12__agent_missions.sql") { "Incomplete local M3 history." }
  }

  @Bean @DependsOnDatabaseInitialization
  fun missionRepository(source: DataSource, manager: DataSourceTransactionManager, mapper: ObjectMapper, audit: AuditTrail): AgentMissionRepository {
    require(manager.dataSource === source)
    return JdbcAgentMissionRepository(source, TransactionTemplate(manager), mapper, audit)
  }
  @Bean fun missionService(store: AgentMissionRepository, identity: TenantAccessResolver, folders: ClosingFolderAccess,
    mapping: MappingMissionAccess, sdk: MissionSimulationAccess) = AgentMissionService(store, identity, folders, AgentMissionTools(mapping), sdk,
    Clock.systemUTC(), Duration.parse(env.getRequiredProperty("ritomer.missions.demo-duration")))
  @Bean fun missionLifecycle(service: AgentMissionService) = AgentMissionLifecycle(service)

  companion object {
    fun validate(env: Environment) {
      require(env.activeProfiles.toSet() == setOf("local") && env.getProperty("spring.datasource.url") == CAMPAIGN_URL &&
        env.getProperty("spring.datasource.username") == CAMPAIGN_ROLE &&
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
