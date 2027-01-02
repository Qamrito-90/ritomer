package ch.qamwaq.ritomer.mcp

import ch.qamwaq.ritomer.closing.domain.ClosingFolderStatus
import ch.qamwaq.ritomer.controls.access.BalancePreparationTool
import ch.qamwaq.ritomer.controls.application.ControlsService
import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead.Refusal as Denied
import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead.Success
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.identity.application.LOCAL_SESSION_REVIEWER_ACTOR_ID as ACTOR
import ch.qamwaq.ritomer.identity.application.ActorAccessRevokedException
import ch.qamwaq.ritomer.identity.domain.TenantRole
import ch.qamwaq.ritomer.mapping.access.UnmappedAccountsTool
import ch.qamwaq.ritomer.mapping.access.UnmappedAccountsTool.Refusal
import ch.qamwaq.ritomer.mapping.access.UnmappedAccountsTool.Report
import ch.qamwaq.ritomer.mapping.application.ManualMappingService
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.COMPLETE
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.EMPTY
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.EXCLUDED
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.FOREIGN
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.PARTIAL
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.TENANT
import ch.qamwaq.ritomer.shared.application.AppendAuditEventCommand
import ch.qamwaq.ritomer.shared.application.AuditTrail
import java.time.Instant
import kotlin.time.measureTimedValue
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Timeout
import org.mockito.Mockito

class UnmappedAccountsToolTest {
  private val session = SyntheticMappingSession()
  private val params = mapOf("closingFolderId" to PARTIAL.toString())

  @Test
  fun `strict input and audit exclude raw arguments labels amounts and credentials`() {
    val tool = session.tool()
    val summary = session.preparation()
    val invalid = listOf(null, emptyMap<String, Any>(), params + ("role" to "ADMIN"),
      params + ("tenantId" to "PRIVATE_INPUT"), params + ("actorId" to ACTOR.toString()),
      params + ("targetCode" to "BS.ASSET"), mapOf("closingFolderId" to 1),
      mapOf("closingFolderId" to "0-0-4-8-1"), mapOf("closingFolderId" to listOf(PARTIAL.toString())))
    invalid.forEach { assertThat(tool.call(it)).isEqualTo(Refusal.PARAMETRES_INVALIDES) }
    assertThat(tool.call(params)).isInstanceOf(Report::class.java)
    invalid.forEach { assertThat(summary.call(it)).isEqualTo(Denied.PARAMETRES_INVALIDES) }
    assertThat(summary.call(params)).isInstanceOf(Success::class.java)
    val events = session.events.auditEvents().map { it.command }.filter { it.action == "TOOL_READ" }
    assertThat(events.map { it.resourceId }).containsExactlyElementsOf(
      List(invalid.size + 1) { "list_unmapped_accounts" } + List(invalid.size + 1) { "get_balance_preparation" }
    )
    assertThat(events.map { it.correlation.requestId }).doesNotHaveDuplicates()
    events.forEachIndexed { index, it ->
      assertThat(it.tenantId).isEqualTo(TENANT)
      assertThat(it.actorUserId).isEqualTo(ACTOR)
      assertThat(it.actorSubject).isNull()
      Instant.parse(it.metadata["at"] as String)
      UUID.fromString(it.correlation.requestId)
      val accepted = index == invalid.size || it === events.last()
      assertThat(it.metadata - "at").isEqualTo(mapOf(
        "outcome" to when (index) {
          invalid.size -> "PENDING"
          events.lastIndex -> "OK"
          else -> "PARAMETRES_INVALIDES"
        },
        "folder" to if (accepted) PARTIAL.toString() else null,
        "version" to if (accepted) 1 else null
      ))
    }
    assertThat(events.filter { it.metadata["folder"] == null }.toString()).doesNotContain(PARTIAL.toString(), "PRIVATE_INPUT", "ADMIN")
    assertThat(events.toString()).doesNotContain("Compte de passage", "debit", "credit", "accountCode", "opaqueAuth")
  }

  @Test
  fun `tenant and folder are enforced separately even with an overbroad host list`() {
    val tool = session.tool()
    for (id in listOf(EXCLUDED, FOREIGN, UUID.randomUUID())) {
      assertThat(tool.call(mapOf("closingFolderId" to id.toString()))).isEqualTo(Refusal.DOSSIER_INDISPONIBLE)
    }
    val broad = UnmappedAccountsTool(session.mapping, session.reviewer, setOf(FOREIGN), session.audit)
    assertThat(broad.call(mapOf("closingFolderId" to FOREIGN.toString()))).isEqualTo(Refusal.DOSSIER_INDISPONIBLE)
    val foreign = BalancePreparationTool(session.controls, session.reviewer, setOf(FOREIGN), session.audit)
    assertThat(foreign.call(mapOf("closingFolderId" to FOREIGN.toString()))).isEqualTo(Denied.DOSSIER_INDISPONIBLE)
    val noRole = TenantAccessResolver { session.reviewer.resolveRequiredTenantAccess().copy(effectiveRoles = emptySet()) }
    val restricted = BalancePreparationTool(session.controls, noRole, setOf(PARTIAL), session.audit)
    assertThat(restricted.call(params)).isEqualTo(Denied.DOSSIER_INDISPONIBLE)
    assertThat(session.events.auditEvents().toString()).doesNotContain(FOREIGN.toString(), EXCLUDED.toString())
  }

  @Test
  fun `the catalog cannot open a new tool without active authority`() {
    session.identities.setUserStatus(ACTOR, "DISABLED")
    assertThatThrownBy { session.preparation() }.isInstanceOf(ActorAccessRevokedException::class.java)
    assertThatThrownBy { session.tool() }.isInstanceOf(ActorAccessRevokedException::class.java)
  }

  @Test
  fun `a prior success cannot survive a change of authority`() {
    val changes = listOf<SyntheticMappingSession.() -> Unit>(
      { identities.setMembershipStatus(ACTOR, TENANT, "REVOKED") },
      { identities.setUserStatus(ACTOR, "DISABLED") },
      { identities.setTenantStatus(ACTOR, TENANT, "DISABLED") },
      { identities.replaceRoles(ACTOR, TENANT, TenantRole.ADMIN) },
      { identities.failActorIdReads() },
      { folders.failReads() }
    )
    changes.forEach { change ->
      val s = SyntheticMappingSession()
      val tool = s.tool()
      val summary = s.preparation()
      assertThat(summary.call(params)).isInstanceOf(Success::class.java)
      assertThat(tool.call(params)).isInstanceOf(Report::class.java)
      change(s)
      assertThat(summary.call(params)).isEqualTo(Denied.DOSSIER_INDISPONIBLE)
      assertThat(tool.call(params)).isEqualTo(Refusal.DOSSIER_INDISPONIBLE)
      assertThat(s.events.auditEvents().last().command.metadata).containsEntry("outcome", "DOSSIER_INDISPONIBLE")
    }
  }

  @Test
  fun `limits refuse whole result without truncation and audit failure releases nothing`() {
    val tool = session.tool()
    session.importBalance(PARTIAL, (1..101).joinToString("\n") { "A$it,Libellé,0,0" })
    assertThat(tool.call(params)).isEqualTo(Refusal.RESULTAT_TROP_VOLUMINEUX)
    val summary = session.preparation()
    val expected = BalancePreparationTool.Report("DRAFT", 2, BalancePreparationTool.Mapping(101, 101), "COMPLETE_MANUAL_MAPPING")
    val times = List(10) {
      val (result, elapsed) = measureTimedValue { summary.call(params) }
      assertThat((result as Success).report).isEqualTo(expected)
      elapsed.inWholeMicroseconds
    }
    println("M62_SYNTHETIC_101_KOTLIN_US=$times")
    session.importBalance(PARTIAL, "1098,${"é".repeat(17000)},0,0")
    assertThat(tool.call(params)).isEqualTo(Refusal.RESULTAT_TROP_VOLUMINEUX)
    session.importBalance(PARTIAL, "1098,Test,0,0")
    val unavailable = object : AuditTrail {
      override fun append(command: AppendAuditEventCommand): UUID = error("PRIVATE_INPUT")
    }
    val broken = session.tool(unavailable)
    assertThat(session.preparation(unavailable).call(params)).isEqualTo(Denied.SERVICE_INDISPONIBLE)
    repeat(50) { assertThat(summary.call(null)).isEqualTo(Denied.PARAMETRES_INVALIDES) }
    assertThat(summary.call(params)).isEqualTo(Denied.LIMITE_ATTEINTE)
    assertThat(broken.call(params)).isEqualTo(Refusal.SERVICE_INDISPONIBLE)
    repeat(58) { assertThat(tool.call(params)).isInstanceOf(Report::class.java) }
    assertThat(tool.call(params)).isEqualTo(Refusal.LIMITE_ATTEINTE)
  }

  @Test
  fun `archives keep the latest facts but never suggest an action`() {
    val tool = session.preparation()
    for (id in listOf(EMPTY, PARTIAL, COMPLETE)) {
      val args = mapOf("closingFolderId" to id.toString())
      val before = (tool.call(args) as Success).report
      session.folders.save(checkNotNull(session.folders.findById(id)).copy(status = ClosingFolderStatus.ARCHIVED))
      val after = (tool.call(args) as Success).report
      assertThat(after).isEqualTo(before.copy(closingFolderStatus = "ARCHIVED", nextAction = null))
    }
  }

  @Test
  fun `one Controls call per read and no release on inconsistent data or concurrent revocation`() {
    val access = session.reviewer.resolveRequiredTenantAccess()
    val current = session.controls.getControls(access, PARTIAL)
    val controls = Mockito.mock(ControlsService::class.java)
    val tool = BalancePreparationTool(controls, session.reviewer, setOf(PARTIAL), session.audit)
    val counts = current.mappingSummary
    val invalid = listOf(
      current.copy(closingFolderId = FOREIGN), current.copy(latestImportPresent = false),
      current.copy(latestImportVersion = 0), current.copy(latestImportVersion = null),
      current.copy(mappingSummary = counts.copy(unmapped = -1)), current.copy(mappingSummary = counts.copy(total = 1)),
      current.copy(mappingSummary = counts.copy(mapped = 0)), current.copy(unmappedAccounts = emptyList()),
      current.copy(nextAction = null), current.copy(nextAction = current.nextAction!!.copy(actionable = false))
    )
    for (view in invalid) {
      Mockito.`when`(controls.getControls(access, PARTIAL)).thenReturn(view)
      assertThat(tool.call(params)).isEqualTo(Denied.RESULTAT_INCOHERENT)
    }
    Mockito.`when`(controls.getControls(access, PARTIAL)).thenReturn(current).thenAnswer {
      session.identities.setMembershipStatus(ACTOR, TENANT, "REVOKED")
      current
    }
    assertThat(tool.call(params)).isInstanceOf(Success::class.java)
    assertThat(tool.call(params)).isEqualTo(Denied.DOSSIER_INDISPONIBLE)
    session.identities.setMembershipStatus(ACTOR, TENANT, "ACTIVE")
    assertThat(tool.call(params)).isEqualTo(Denied.DOSSIER_INDISPONIBLE)
    Mockito.verify(controls, Mockito.times(invalid.size + 2)).getControls(access, PARTIAL)
  }

  @Test
  @Timeout(8)
  fun `a blocked projection times out and invalidates this session`() {
    val access = session.reviewer.resolveRequiredTenantAccess()
    val slow = Mockito.mock(ManualMappingService::class.java)
    val interrupted = CountDownLatch(1)
    Mockito.`when`(slow.getProjection(access, PARTIAL)).thenAnswer {
      try {
        CountDownLatch(1).await(10, TimeUnit.SECONDS)
      } finally {
        interrupted.countDown()
      }
      error("Unexpected late response")
    }
    val tool = UnmappedAccountsTool(slow, session.reviewer, setOf(PARTIAL), session.audit)
    assertThat(tool.call(params)).isEqualTo(Refusal.DELAI_DEPASSE)
    assertThat(interrupted.await(1, TimeUnit.SECONDS)).isTrue()
    assertThat(session.events.auditEvents().last().command.metadata).containsEntry("outcome", "DELAI_DEPASSE")
    assertThat(tool.call(params)).isEqualTo(Refusal.DOSSIER_INDISPONIBLE)
  }

  @Test
  fun `inconsistent service data never becomes a valid report`() {
    val access = session.reviewer.resolveRequiredTenantAccess()
    val current = session.mapping.getProjection(access, PARTIAL)
    val broken = Mockito.mock(ManualMappingService::class.java)
    val tool = UnmappedAccountsTool(broken, session.reviewer, setOf(PARTIAL), session.audit)
    for (projection in listOf(
      current.copy(summary = current.summary.copy(unmapped = 0)),
      current.copy(latestImportVersion = null), current.copy(latestImportVersion = 0),
      current.copy(closingFolderId = FOREIGN), current.copy(lines = current.lines + current.lines.first())
    )) {
      Mockito.`when`(broken.getProjection(access, PARTIAL)).thenReturn(projection)
      assertThat(tool.call(params)).isEqualTo(Refusal.RESULTAT_INCOHERENT)
    }
  }
}
