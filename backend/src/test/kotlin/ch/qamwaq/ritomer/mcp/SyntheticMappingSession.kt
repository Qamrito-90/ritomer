package ch.qamwaq.ritomer.mcp

import ch.qamwaq.ritomer.IdentityTestConfiguration
import ch.qamwaq.ritomer.closing.domain.ClosingFolder
import ch.qamwaq.ritomer.closing.domain.ClosingFolderStatus
import ch.qamwaq.ritomer.controls.access.ControlsToolCatalog
import ch.qamwaq.ritomer.controls.application.ControlsService
import ch.qamwaq.ritomer.identity.access.CurrentTenantAccessResolver
import ch.qamwaq.ritomer.identity.application.ActorResolutionSupport
import ch.qamwaq.ritomer.identity.application.LOCAL_SESSION_ACCOUNTANT_ACTOR_ID
import ch.qamwaq.ritomer.identity.application.LOCAL_SESSION_ACCOUNTANT_ACTOR_KEY
import ch.qamwaq.ritomer.identity.application.LOCAL_SESSION_REVIEWER_ACTOR_ID
import ch.qamwaq.ritomer.identity.application.LOCAL_SESSION_REVIEWER_ACTOR_KEY
import ch.qamwaq.ritomer.identity.application.SessionAuthenticationService
import ch.qamwaq.ritomer.identity.domain.AppUser
import ch.qamwaq.ritomer.identity.domain.TenantRole
import ch.qamwaq.ritomer.imports.access.RepositoryBalanceImportAccess
import ch.qamwaq.ritomer.imports.application.BalanceImportCsvParser
import ch.qamwaq.ritomer.imports.application.BalanceImportService
import ch.qamwaq.ritomer.mapping.access.DerivedManualMappingAccess
import ch.qamwaq.ritomer.mapping.access.MappingToolCatalog
import ch.qamwaq.ritomer.mapping.application.ClasspathManualMappingTargetCatalog
import ch.qamwaq.ritomer.mapping.application.ManualMappingService
import ch.qamwaq.ritomer.mapping.application.ManualMappingUpsertCommand
import ch.qamwaq.ritomer.shared.application.AuditCorrelationContext
import ch.qamwaq.ritomer.shared.application.AuditCorrelationContextProvider
import ch.qamwaq.ritomer.shared.application.AuditTrail
import ch.qamwaq.ritomer.shared.application.TenantContext
import ch.qamwaq.ritomer.shared.application.TenantContextProvider
import ch.qamwaq.ritomer.shared.application.TenantHeaderStatus
import java.time.Clock
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.beans.factory.support.StaticListableBeanFactory
import org.springframework.mock.web.MockMultipartFile

/** Ephemeral repositories, real authentication, import and mapping services. No web or JDBC context. */
internal class SyntheticMappingSession(private val clock: Clock = Clock.systemUTC()) {
  private val config = IdentityTestConfiguration()
  val identities = config.identityTestStore()
  val folders = config.closingFolderTestStore()
  val events = config.auditTestStore()
  val audit = config.auditTrail(events)
  private val users = config.appUserRepository(identities)
  private val memberships = config.tenantMembershipRepository(identities)
  private val folderAccess = config.closingFolderAccess(folders)
  private val balances = config.balanceImportRepository(config.balanceImportTestStore())
  private val mappings = config.manualMappingRepository(config.manualMappingTestStore())
  private val catalog = ClasspathManualMappingTargetCatalog()
  private val correlation = AuditCorrelationContextProvider { AuditCorrelationContext(UUID.randomUUID().toString()) }
  private val imports = BalanceImportService(folderAccess, balances, BalanceImportCsvParser(), audit, correlation)
  private val projection = DerivedManualMappingAccess(RepositoryBalanceImportAccess(balances), mappings, catalog)
  val mapping = ManualMappingService(folderAccess, projection, mappings, catalog, audit, correlation)
  val controls = ControlsService(folderAccess, projection)
  private val allowed = setOf(PARTIAL, COMPLETE, EMPTY)

  private val tenant = object : TenantContextProvider {
    override fun currentTenantContext() = TenantContext(TenantHeaderStatus.VALID, TENANT)
    override fun bindAuthorizedTenant(tenantId: UUID) = check(tenantId == TENANT)
    override fun clearAuthorizedTenant() = Unit
  }

  private fun login(id: UUID, key: String, role: TenantRole): CurrentTenantAccessResolver {
    val subject = "synthetic-${role.name}"
    identities.saveUser(AppUser(id, subject, null, null, AppUser.ACTIVE_STATUS))
    identities.seedActiveMembership(subject, TENANT, "m61", "Fiduciaire fictive", role)
    val clocks = StaticListableBeanFactory(mapOf("clock" to clock)).getBeanProvider(Clock::class.java)
    val actor = SessionAuthenticationService(users, memberships, clocks).authenticateLocalActor(key)
    val authority = ActorResolutionSupport(users, memberships, {
      check(clock.instant().isBefore(actor.authenticatedAt.plusSeconds(300)))
      actor
    }, tenant)
    return CurrentTenantAccessResolver(authority, tenant)
  }

  private val accountant = login(LOCAL_SESSION_ACCOUNTANT_ACTOR_ID, LOCAL_SESSION_ACCOUNTANT_ACTOR_KEY, TenantRole.ACCOUNTANT)
  val reviewer = login(LOCAL_SESSION_REVIEWER_ACTOR_ID, LOCAL_SESSION_REVIEWER_ACTOR_KEY, TenantRole.REVIEWER)

  init {
    val now = OffsetDateTime.now(clock)
    for (id in listOf(PARTIAL, COMPLETE, EMPTY, FOREIGN, EXCLUDED)) {
      folders.save(ClosingFolder(
        id, if (id == FOREIGN) OTHER_TENANT else TENANT, "Synthétique",
        LocalDate.of(2025, 1, 1), LocalDate.of(2025, 12, 31), null,
        ClosingFolderStatus.DRAFT, null, null, now, now
      ))
    }
    importBalance(PARTIAL, "1000,Caisse,30,0\n1098,Compte de passage,0,20\n1099,Compte à clarifier,0,10")
    importBalance(COMPLETE, "1000,Caisse,10,0\n2000,Fournisseurs,0,10")
    for (id in listOf(PARTIAL, COMPLETE)) {
      mapAccount(id, "1000", "BS.ASSET.CASH_AND_EQUIVALENTS")
    }
    mapAccount(COMPLETE, "2000", "BS.LIABILITY.TRADE_PAYABLES")
  }

  private fun mapAccount(folder: UUID, code: String, target: String) {
    mapping.upsert(accountant.resolveRequiredTenantAccess(), folder, ManualMappingUpsertCommand(code, target))
  }

  fun importBalance(folder: UUID, rows: String) {
    val csv = "accountCode,accountLabel,debit,credit\n$rows\n".toByteArray()
    val file = MockMultipartFile("file", "synthetic.csv", "text/csv", csv)
    imports.create(accountant.resolveRequiredTenantAccess(), folder, file)
  }

  fun tool(trail: AuditTrail = audit) =
    MappingToolCatalog(mapping, reviewer, trail).unmappedAccounts(allowed)

  fun preparation(trail: AuditTrail = audit) =
    ControlsToolCatalog(controls, reviewer, trail).balancePreparation(allowed)

  companion object {
    val TENANT = UUID(1, 1)
    val OTHER_TENANT = UUID(1, 2)
    val PARTIAL = UUID.fromString("00000000-0000-4000-8000-000000000001")
    val COMPLETE = UUID.fromString("00000000-0000-4000-8000-000000000002")
    val EMPTY = UUID.fromString("00000000-0000-4000-8000-000000000003")
    val FOREIGN = UUID.fromString("00000000-0000-4000-8000-000000000004")
    val EXCLUDED = UUID.fromString("00000000-0000-4000-8000-000000000005")
  }
}
