package ch.qamwaq.ritomer.mcp

import ch.qamwaq.ritomer.identity.application.LOCAL_SESSION_REVIEWER_ACTOR_ID as ACTOR
import ch.qamwaq.ritomer.identity.application.ActorAccessRevokedException
import ch.qamwaq.ritomer.identity.domain.TenantRole
import ch.qamwaq.ritomer.mapping.access.UnmappedAccountsTool
import ch.qamwaq.ritomer.mapping.access.UnmappedAccountsTool.Refusal
import ch.qamwaq.ritomer.mapping.access.UnmappedAccountsTool.Report
import ch.qamwaq.ritomer.mapping.application.ManualMappingService
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.EXCLUDED
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.FOREIGN
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.PARTIAL
import ch.qamwaq.ritomer.mcp.SyntheticMappingSession.Companion.TENANT
import ch.qamwaq.ritomer.shared.application.AppendAuditEventCommand
import ch.qamwaq.ritomer.shared.application.AuditTrail
import java.time.Instant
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
    val invalid = listOf(null, emptyMap<String, Any>(), params + ("role" to "ADMIN"),
      params + ("tenantId" to "PRIVATE_INPUT"), params + ("actorId" to ACTOR.toString()),
      params + ("targetCode" to "BS.ASSET"), mapOf("closingFolderId" to 1),
      mapOf("closingFolderId" to "0-0-4-8-1"), mapOf("closingFolderId" to listOf(PARTIAL.toString())))
    invalid.forEach { assertThat(tool.call(it)).isEqualTo(Refusal.PARAMETRES_INVALIDES) }
    assertThat(tool.call(params)).isInstanceOf(Report::class.java)
    val events = session.events.auditEvents().map { it.command }.filter { it.action == "TOOL_READ" }
    assertThat(events).hasSize(invalid.size + 1)
    assertThat(events.map { it.correlation.requestId }).doesNotHaveDuplicates()
    events.forEach {
      assertThat(it.tenantId).isEqualTo(TENANT)
      assertThat(it.actorUserId).isEqualTo(ACTOR)
      assertThat(it.actorSubject).isNull()
      assertThat(it.resourceId).isEqualTo("list_unmapped_accounts")
      Instant.parse(it.metadata["at"] as String)
      UUID.fromString(it.correlation.requestId)
      val accepted = it === events.last()
      assertThat(it.metadata - "at").isEqualTo(mapOf(
        "outcome" to if (accepted) "PENDING" else "PARAMETRES_INVALIDES",
        "folder" to if (accepted) PARTIAL.toString() else null,
        "version" to if (accepted) 1 else null
      ))
    }
    assertThat(events.dropLast(1).toString()).doesNotContain(PARTIAL.toString(), "PRIVATE_INPUT", "ADMIN")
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
    assertThat(session.events.auditEvents().toString()).doesNotContain(FOREIGN.toString(), EXCLUDED.toString())
  }

  @Test
  fun `the catalog cannot open a new tool without active authority`() {
    session.identities.setUserStatus(ACTOR, "DISABLED")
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
      assertThat(tool.call(params)).isInstanceOf(Report::class.java)
      change(s)
      assertThat(tool.call(params)).isEqualTo(Refusal.DOSSIER_INDISPONIBLE)
      assertThat(s.events.auditEvents().last().command.metadata).containsEntry("outcome", "DOSSIER_INDISPONIBLE")
    }
  }

  @Test
  fun `limits refuse whole result without truncation and audit failure releases nothing`() {
    val tool = session.tool()
    session.importBalance(PARTIAL, (1..101).joinToString("\n") { "A$it,Libellé,0,0" })
    assertThat(tool.call(params)).isEqualTo(Refusal.RESULTAT_TROP_VOLUMINEUX)
    session.importBalance(PARTIAL, "1098,${"é".repeat(17000)},0,0")
    assertThat(tool.call(params)).isEqualTo(Refusal.RESULTAT_TROP_VOLUMINEUX)
    session.importBalance(PARTIAL, "1098,Test,0,0")
    val broken = session.tool(object : AuditTrail {
      override fun append(command: AppendAuditEventCommand): UUID = error("PRIVATE_INPUT")
    })
    assertThat(broken.call(params)).isEqualTo(Refusal.SERVICE_INDISPONIBLE)
    repeat(58) { assertThat(tool.call(params)).isInstanceOf(Report::class.java) }
    assertThat(tool.call(params)).isEqualTo(Refusal.LIMITE_ATTEINTE)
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
