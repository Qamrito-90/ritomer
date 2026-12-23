package ch.qamwaq.ritomer

import ch.qamwaq.ritomer.ai.access.MissionSimulationAccess
import ch.qamwaq.ritomer.ai.infrastructure.openai.LocalMappingSimulator
import ch.qamwaq.ritomer.ai.infrastructure.openai.armSimulatedTrial
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.devtools.DemoSeedLocalDataset
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.identity.domain.TenantRole
import ch.qamwaq.ritomer.mapping.access.MappingMissionAccess
import ch.qamwaq.ritomer.missions.MemoryMissions
import ch.qamwaq.ritomer.missions.application.*
import java.nio.file.Files
import java.time.Clock
import java.time.Duration
import java.util.UUID
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*

@Import(AgentMissionApiTest.LocalBeans::class)
class AgentMissionApiTest : LocalInferenceApiFixture() {
  @TestConfiguration(proxyBeanMethods = false)
  class LocalBeans {
    @Bean fun missionTestService(identity: TenantAccessResolver, folders: ClosingFolderAccess,
      mapping: MappingMissionAccess, sdk: MissionSimulationAccess) = AgentMissionService(MemoryMissions(), identity, folders,
      mapping, sdk, Clock.systemUTC(), Duration.ofMinutes(2), assignmentsEnabled = true)
  }
  companion object {
    val simulator = LocalMappingSimulator()
    val state = Files.createTempDirectory("m3-050-api-")
    @JvmStatic @DynamicPropertySource fun properties(r: DynamicPropertyRegistry) {
      r.add("ritomer.missions.enabled") { "true" }
      r.add("ritomer.ai.mapping-local-inference.enabled") { "true" }
      r.add("ritomer.ai.mapping-local-inference.port") { simulator.port }
      r.add("ritomer.ai.mapping-local-inference.state-directory") { state.toString() }
    }
    @JvmStatic @AfterAll fun stop() = simulator.close()
  }
  @Test fun `M4 decision applies the durable version and preserves it after manual removal`() {
    val data = DemoSeedLocalDataset.m4Folder
    val now = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC)
    val actor = DemoSeedLocalDataset.userId
    context.getBean(ClosingFolderTestStore::class.java).save(ch.qamwaq.ritomer.closing.domain.ClosingFolder(
      data.closingFolderId, tenant, data.closingFolderName, data.periodStartOn, data.periodEndOn, data.closingFolderExternalRef,
      ch.qamwaq.ritomer.closing.domain.ClosingFolderStatus.DRAFT, null, null, now, now))
    context.getBean(BalanceImportTestStore::class.java).save(ch.qamwaq.ritomer.imports.domain.BalanceImportSnapshot(
      ch.qamwaq.ritomer.imports.domain.BalanceImport(data.balanceImportId,tenant,data.closingFolderId,1,data.sourceFileName,now,
        actor,data.balanceLines.size,data.totalDebit,data.totalCredit), data.balanceLines.map {
        ch.qamwaq.ritomer.imports.domain.BalanceImportLine(it.lineNo,it.accountCode,it.accountLabel,it.debit,it.credit)
      }))
    val (session, csrf) = login()
    val base = "/api/closing-folders/${data.closingFolderId}"
    val route = "$base/accounts/1100/missions"
    fun send(path: String, body: Any) = mvc.perform(local(post(path)).session(session).header("X-CSRF-TOKEN", csrf)
      .header("X-Tenant-Id", tenant).contentType("application/json").content(mapper.writeValueAsBytes(body))).andReturn().response
    val catalog = context.getBean(MappingMissionAccess::class.java).catalog()
    val probe = context.getBean(MissionSimulationAccess::class.java) as ch.qamwaq.ritomer.ai.infrastructure.openai.OpenAiMappingSuggestionAdapter
    armSimulatedTrial(state)
    probe.infer(ch.qamwaq.ritomer.ai.access.MappingInferenceInput("1100", "Clients", catalog.candidates))
    armSimulatedTrial(state, missionHash = simulator.wireHashes.last())
    val id = UUID.randomUUID()
    val started = send(route, mapOf("missionId" to id))
    assertThat(started.status).isEqualTo(200)
    val v = mapper.readTree(started.contentAsString)["mission"]
    val p = v["proposal"]
    val command = mapOf("action" to "CORRECT", "targetCode" to "BS.ASSET.TRADE_RECEIVABLES", "revision" to v["revision"].asInt(),
      "proposalId" to p["id"].asText(), "proposalVersion" to 1)
    val endpoint = "$route/$id/decisions"
    val saved = send(endpoint, command)
    assertThat(saved.status).isEqualTo(200)
    val receipt = mapper.readTree(saved.contentAsString).at("/mission/receipt")
    assertThat(receipt["action"].asText()).isEqualTo("CORRECT")
    val row = mappings.mappings(tenant,data.closingFolderId).single()
    assertThat(receipt["mappingId"].asText()).isEqualTo(row.id.toString())
    assertThat(row.targetCode).isEqualTo("BS.ASSET.TRADE_RECEIVABLES")
    val removal = mvc.perform(local(delete("$base/mappings/manual").param("accountCode","1100")).session(session)
      .header("X-CSRF-TOKEN",csrf).header("X-Tenant-Id",tenant)).andReturn().response
    assertThat(removal.status).isEqualTo(204)
    assertThat(mapper.readTree(send(endpoint,command).contentAsString).at("/mission/receipt")).isEqualTo(receipt)
    assertThat(send(endpoint,command + ("targetCode" to "BS.ASSET.OTHER_RECEIVABLES")).status).isEqualTo(409)
    assertThat(mappings.mappings(tenant,data.closingFolderId)).isEmpty()
  }

  @Test fun `authenticated mission uses one exact simulator grant and agreement leaves manual mapping free`() {
    val path = "/api/closing-folders/$folder/accounts/1000/missions"
    val (session, csrf) = login()
    fun send(path: String, body: Any, token: String = csrf, tenantId: UUID = tenant) = mvc.perform(local(post(path)).session(session)
      .header("X-CSRF-TOKEN", token).header("X-Tenant-Id", tenantId).contentType("application/json")
      .content(mapper.writeValueAsBytes(body))).andReturn().response
    val id = UUID.randomUUID()
    val create = mapOf("missionId" to id)
    assertThat(mvc.perform(local(get(path)).header("X-Tenant-Id", tenant)).andReturn().response.status).isIn(401, 403)
    assertThat(send(path, create,"invalid").status).isEqualTo(403)
    val unrelated = "/api/closing-folders/${UUID.randomUUID()}/accounts/1000/missions"
    assertThat(send(unrelated, create).status).isEqualTo(404)
    assertThat(send(path, create, tenantId = UUID.randomUUID()).status).isEqualTo(403)
    armSimulatedTrial(state)
    assertThat(send(api, emptyMap<String, String>()).status).isEqualTo(200)
    val wireHash = simulator.wireHashes.last()
    println("M3_SYNTHETIC_REQUEST_SHA256=$wireHash")
    val trialId = armSimulatedTrial(state, missionHash = wireHash)
    val response = send(path, create)
    assertThat(response.status).isEqualTo(200)
    val view = mapper.readTree(response.contentAsString)
    assertThat(view.at("/mission/status").asText()).isEqualTo("WAITING")
    assertThat(view.at("/mission/trialId").asText()).isEqualTo(trialId.toString())
    val p = view.at("/mission/proposal")
    val decision = mapOf("action" to "AGREE","revision" to view.at("/mission/revision").asInt(),"proposalId" to p["id"].asText(),"proposalVersion" to 1)
    val actor = DemoSeedLocalDataset.accountantActor.userId
    identity.replaceRoles(actor, tenant, TenantRole.REVIEWER)
    assertThat(send("$path/$id/decisions", decision).status).isEqualTo(403)
    identity.replaceRoles(actor, tenant, TenantRole.ACCOUNTANT)
    assertThat(send("$path/$id/decisions", decision).status).isEqualTo(200)
    val history = mvc.perform(local(get("$path/$id")).session(session).header("X-Tenant-Id", tenant)).andReturn().response
    assertThat(mapper.readTree(history.contentAsString).at("/history").last()["actorId"].asText()).isEqualTo(actor.toString())
    assertThat(mapper.readTree(history.contentAsString).at("/mission/status").asText()).isEqualTo("AGREED")
    assertThat(simulator.trialIds.count { it == trialId.toString() }).isOne()
    assertThat(mappings.mappings(tenant, folder)).isEmpty()
  }
}
