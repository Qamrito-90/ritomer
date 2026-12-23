package ch.qamwaq.ritomer.missions.infrastructure.shared

import ch.qamwaq.ritomer.ai.access.MissionSimulationAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.access.MappingMissionAccess
import ch.qamwaq.ritomer.missions.application.AgentMissionService
import ch.qamwaq.ritomer.missions.infrastructure.local.AgentMissionLifecycle
import ch.qamwaq.ritomer.missions.infrastructure.persistence.JdbcAgentMissionRepository
import ch.qamwaq.ritomer.missions.infrastructure.persistence.JdbcSharedMissionCoordination
import ch.qamwaq.ritomer.shared.application.AuditTrail
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.Profile
import org.springframework.core.env.Environment
import org.springframework.jdbc.datasource.DataSourceTransactionManager
import org.springframework.scheduling.annotation.EnableScheduling
import org.springframework.transaction.support.TransactionTemplate
import java.time.Clock
import java.time.Duration
import javax.sql.DataSource

@Configuration(proxyBeanMethods = false)
@Profile("shared-internal")
@ConditionalOnProperty(name = ["ritomer.missions.enabled"], havingValue = "true")
@EnableScheduling
class SharedAgentMissionConfiguration(env: Environment) : WorkspaceCapabilityContributor {
  override val workspaceCapability = "M4_SHARED_MISSIONS"

  init {
    require(env.activeProfiles.toSet() == setOf("shared-internal"))
    require(env.getProperty("ritomer.security.session.enabled") == "true")
    require(env.getProperty("spring.flyway.enabled") == "false")
    listOf("ritomer.closing-missions.enabled", "ritomer.journal.enabled", "ritomer.ai.mapping-local-inference.enabled",
      "ritomer.ai.mapping-local-inference.real-enabled").forEach { require(env.getProperty(it, "false") == "false") }
  }

  @Bean fun sharedMissionCoordination(source: DataSource) = JdbcSharedMissionCoordination(source)

  @Bean fun sharedMissionService(source: DataSource, manager: DataSourceTransactionManager, mapper: ObjectMapper,
    audit: AuditTrail, identity: TenantAccessResolver, folders: ClosingFolderAccess, mapping: MappingMissionAccess,
    simulator: MissionSimulationAccess, coordination: JdbcSharedMissionCoordination): AgentMissionService {
    require(manager.dataSource === source)
    val store = JdbcAgentMissionRepository(source, TransactionTemplate(manager), mapper, audit, decisionDetails = true, guard = coordination)
    return AgentMissionService(store, identity, folders, mapping, simulator, Clock.systemUTC(), Duration.ofMinutes(15), true, coordination)
  }

  @Bean fun sharedMissionLifecycle(service: AgentMissionService) = AgentMissionLifecycle(service)
}
