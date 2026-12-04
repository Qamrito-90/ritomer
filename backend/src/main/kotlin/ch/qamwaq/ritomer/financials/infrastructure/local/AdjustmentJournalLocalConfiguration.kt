package ch.qamwaq.ritomer.financials.infrastructure.local

import ch.qamwaq.ritomer.financials.application.AdjustmentJournalService
import ch.qamwaq.ritomer.financials.application.AdjustmentJournalRepository
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.mapping.access.ManualMappingAccess
import ch.qamwaq.ritomer.shared.application.AuditTrail
import ch.qamwaq.ritomer.shared.application.AuditCorrelationContextProvider
import ch.qamwaq.ritomer.shared.application.LocalClosingMigrations
import java.net.URI
import javax.sql.DataSource
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.boot.autoconfigure.flyway.FlywayConfigurationCustomizer
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.Profile
import org.springframework.core.env.Environment

@Target(AnnotationTarget.CLASS)
@Retention(AnnotationRetention.RUNTIME)
@Profile("local")
@ConditionalOnProperty(name = ["ritomer.journal.enabled"], havingValue = "true")
annotation class LocalAdjustmentJournal

@Configuration(proxyBeanMethods = false)
@LocalAdjustmentJournal
class AdjustmentJournalLocalConfiguration(private val env: Environment) {
  init {
    require(env.activeProfiles.toSet() == setOf("local") &&
      env.getProperty("ritomer.missions.enabled", Boolean::class.java, false) == env.getProperty(LocalClosingMigrations.COMBINED, Boolean::class.java, false)) {
      "Le journal local exige un profil local exclusif."
    }
  }

  @Bean
  fun adjustmentJournal(folders: ClosingFolderAccess, mapping: ManualMappingAccess, repository: AdjustmentJournalRepository,
    audit: AuditTrail, correlation: AuditCorrelationContextProvider) = AdjustmentJournalService(folders, mapping, repository, audit, correlation)

  @Bean
  fun adjustmentPostingReads(repository: AdjustmentJournalRepository) =
    ch.qamwaq.ritomer.financials.access.AdjustmentPostingReadAccess { tenant, folder, version ->
      val rows = repository.postings(tenant, folder).filter { it.importVersion == version }
      val drafts = repository.latest(tenant,folder).associateBy { it.draftId }
      ch.qamwaq.ritomer.financials.access.AdjustmentSnapshot(tenant, folder, version, rows.maxOfOrNull { it.journalRevision } ?: 0L,
        rows.flatMap { row -> row.lines.map { ch.qamwaq.ritomer.financials.access.PostedMovement(row.id, it.accountCode, it.debit, it.credit,
          row.intent.draftId, row.intent.draftRevision, row.intent.originalId, row.intent.reason, row.intent.date,
          row.authorId, row.savedAt, drafts[row.intent.draftId]?.description,drafts[row.intent.draftId]?.replacementFor) } })
    }

  private val migrations = LocalClosingMigrations.journalLocations {
    env.getProperty("ritomer.$it.enabled", Boolean::class.java, false)
  }

  @Bean
  @ConditionalOnProperty(name = ["ritomer.missions.enabled"], havingValue = "false", matchIfMissing = true)
  fun journalLocations() = FlywayConfigurationCustomizer { it.locations(*migrations.keys.toTypedArray()) }

  @Bean
  @ConditionalOnProperty(name = ["ritomer.missions.enabled"], havingValue = "false", matchIfMissing = true)
  fun journalMigration(source: DataSource) = FlywayMigrationStrategy { flyway ->
    val expected = env.getRequiredProperty("ritomer.journal.disposable-jdbc-url")
    check(isJournalTarget(expected) && flyway.configuration.dataSource === source)
    val config = flyway.configuration
    check(config.locations.map { it.descriptor }.toSet() == migrations.keys)
    check(config.table == "flyway_schema_history" && !config.isBaselineOnMigrate && !config.isOutOfOrder &&
      config.isValidateOnMigrate && (config.defaultSchema == null || config.defaultSchema == "public") && config.schemas.all { it == "public" })
    source.connection.use { con ->
      check(con.metaData.url == expected && con.metaData.userName == "ritomer_ux_journal")
      con.createStatement().use { st ->
        st.executeQuery("select current_database(), current_schema(), rolsuper or rolcreatedb or rolcreaterole from pg_roles where rolname=current_user").use { rs ->
          check(rs.next() && rs.getString(1) == "ritomer_ux_journal" && rs.getString(2) == "public" && !rs.getBoolean(3))
        }
      }
    }
    flyway.migrate()
    check(flyway.info().applied().map { it.version.version } == migrations.values.flatten().sorted().map(Int::toString))
  }

  companion object {
    fun isJournalTarget(url: String): Boolean = runCatching {
      val uri = URI(url.removePrefix("jdbc:"))
      url.startsWith("jdbc:postgresql://") && uri.host == "127.0.0.1" && uri.port in 1024..65535 &&
        uri.port !in setOf(5432, 15432, 15450) && uri.path == "/ritomer_ux_journal" &&
        uri.rawQuery == null && uri.rawUserInfo == null && uri.rawFragment == null
    }.getOrDefault(false)
  }
}
