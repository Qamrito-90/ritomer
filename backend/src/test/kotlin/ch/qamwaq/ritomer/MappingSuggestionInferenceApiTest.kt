package ch.qamwaq.ritomer

import ch.qamwaq.ritomer.ai.infrastructure.openai.LocalMappingSimulator
import ch.qamwaq.ritomer.closing.domain.ClosingFolder
import ch.qamwaq.ritomer.closing.domain.ClosingFolderStatus
import ch.qamwaq.ritomer.devtools.DemoSeedLocalDataset
import ch.qamwaq.ritomer.identity.domain.AppUser
import ch.qamwaq.ritomer.identity.domain.TenantRole
import ch.qamwaq.ritomer.imports.domain.BalanceImport
import ch.qamwaq.ritomer.imports.domain.BalanceImportLine
import ch.qamwaq.ritomer.imports.domain.BalanceImportSnapshot
import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.servlet.ServletContext
import jakarta.servlet.SessionTrackingMode
import jakarta.servlet.http.Cookie
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.UUID
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.ApplicationContext
import org.springframework.context.annotation.Import
import org.springframework.mock.web.MockHttpSession
import org.springframework.test.context.ActiveProfiles
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put

/** Same fixture for the API tests and the browser proof on in-memory repositories. */
fun seedLocalInferenceScenario(context: ApplicationContext) {
  val identity = context.getBean(IdentityTestStore::class.java)
  val folders = context.getBean(ClosingFolderTestStore::class.java)
  val imports = context.getBean(BalanceImportTestStore::class.java)
  val dataset = DemoSeedLocalDataset
  val tenant = dataset.tenantId
  val actor = dataset.accountantActor
  val folder = dataset.m2BankFolder
  val now = OffsetDateTime.now(ZoneOffset.UTC)
  identity.saveUser(AppUser(actor.userId, actor.externalSubject, actor.email, actor.displayName, AppUser.ACTIVE_STATUS))
  identity.seedMembership(actor.externalSubject, tenant, dataset.tenantSlug, dataset.tenantLegalName,
    "ACTIVE", "ACTIVE", "ACTIVE", TenantRole.ACCOUNTANT)
  folders.save(ClosingFolder(folder.closingFolderId, tenant, folder.closingFolderName,
    folder.periodStartOn, folder.periodEndOn, folder.closingFolderExternalRef, ClosingFolderStatus.DRAFT,
    null, null, now, now))
  imports.save(BalanceImportSnapshot(BalanceImport(folder.balanceImportId, tenant, folder.closingFolderId,
    folder.balanceImportVersion, folder.sourceFileName, now, actor.userId, folder.balanceLines.size,
    folder.totalDebit, folder.totalCredit), folder.balanceLines.map {
      BalanceImportLine(it.lineNo, it.accountCode, it.accountLabel, it.debit, it.credit)
    }))
}

@SpringBootTest(properties = ["ritomer.security.session.enabled=true", "server.address=127.0.0.1", "server.port=8080"])
@ActiveProfiles("test")
@Import(IdentityTestConfiguration::class)
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
abstract class LocalInferenceApiFixture {
  @Autowired protected lateinit var mvc: MockMvc
  @Autowired protected lateinit var context: ApplicationContext
  @Autowired private lateinit var servlet: ServletContext
  @Autowired protected lateinit var mapper: ObjectMapper
  @Autowired protected lateinit var identity: IdentityTestStore
  @Autowired protected lateinit var mappings: ManualMappingTestStore
  protected val folder = DemoSeedLocalDataset.m2BankFolder.closingFolderId
  protected val tenant = DemoSeedLocalDataset.tenantId
  protected val api = "/api/closing-folders/$folder/mappings/suggestions-v2/accounts/1000/generate"

  @BeforeEach fun arrange() {
    servlet.setSessionTrackingModes(setOf(SessionTrackingMode.COOKIE))
    identity.reset()
    mappings.reset()
    context.getBean(ClosingFolderTestStore::class.java).reset()
    context.getBean(BalanceImportTestStore::class.java).reset()
    seedLocalInferenceScenario(context)
  }

  protected fun login(): Pair<MockHttpSession,String> {
    fun bootstrap(session: MockHttpSession?): Pair<MockHttpSession,String> {
      val req = local(get("/api/session/bootstrap"))
      if (session != null) req.session(session)
      val res = mvc.perform(req).andReturn()
      assertThat(res.response.status).isEqualTo(200)
      return (res.request.getSession(false) as MockHttpSession) to mapper.readTree(res.response.contentAsString).at("/csrf/token").asText()
    }
    val (anon, csrf) = bootstrap(null)
    val res = mvc.perform(local(post("/api/session/local")).session(anon).header("X-CSRF-TOKEN",csrf)
      .contentType("application/json").content("""{"actorKey":"actor-01"}""")).andReturn()
    assertThat(res.response.status).isEqualTo(204)
    return bootstrap(res.request.getSession(false) as MockHttpSession)
  }

  protected fun local(req: MockHttpServletRequestBuilder) = req.header("Host", "127.0.0.1:8080").with {
    it.remoteAddr = "127.0.0.1"
    it.localAddr = "127.0.0.1"
    it.localPort = 8080
    it.serverName = "127.0.0.1"
    it.serverPort = 8080
    if (it.method != "GET") it.addHeader("Origin", "http://127.0.0.1:5173")
    it
  }
}
class MappingSuggestionInferenceDisabledTest : LocalInferenceApiFixture() {
  @Test fun `switch off keeps the account free and creates no provider client`() {
    val (session, token) = login()
    val result = mvc.perform(local(post(api)).session(session).header("X-CSRF-TOKEN", token)
      .header("X-Tenant-Id", tenant)).andReturn()
    assertThat(result.response.status).isEqualTo(200)
    assertThat(mapper.readTree(result.response.contentAsString).at("/items/0/degradationCode").textValue()).isEqualTo("UNAVAILABLE")
    assertThat(context.getBeansOfType(ch.qamwaq.ritomer.ai.access.MappingSuggestionInferenceAccess::class.java)).isEmpty()
    assertThat(mappings.mappings(tenant, folder)).isEmpty()
  }
}

class MappingSuggestionInferenceApiTest : LocalInferenceApiFixture() {
  companion object {
    private val simulator = LocalMappingSimulator()
    private val state = java.nio.file.Files.createTempDirectory("m2-049-api-")
    @JvmStatic @DynamicPropertySource fun properties(registry: DynamicPropertyRegistry) {
      registry.add("ritomer.ai.mapping-local-inference.enabled") { "true" }
      registry.add("ritomer.ai.mapping-local-inference.state-directory") { state.toString() }
      registry.add("ritomer.ai.mapping-local-inference.real-enabled") { "false" }
      registry.add("ritomer.ai.mapping-local-inference.port") { simulator.port }
    }
    @JvmStatic @AfterAll fun stopSimulator() = simulator.close()
  }

  @Test fun `session csrf tenant folder role and provenance are checked before generation`() {
    val id = ch.qamwaq.ritomer.ai.infrastructure.openai.armSimulatedTrial(state)
    val before = simulator.requests.size
    val (session, token) = login()
    fun request(url: String, requestedTenant: UUID, csrf: String?) =
      mvc.perform(local(post(url)).session(session).header("X-Tenant-Id", requestedTenant).apply {
        if (csrf != null) header("X-CSRF-TOKEN", csrf)
      }).andReturn().response
    assertThat(mvc.perform(local(post(api))).andReturn().response.status).isIn(401,403)
    assertThat(request(api, tenant, null).status).isEqualTo(403)
    val invalidTenant = mvc.perform(local(post(api)).session(session).header("X-CSRF-TOKEN", token)
      .header("X-Tenant-Id", "invalid")).andReturn().response
    assertThat(invalidTenant.status).isEqualTo(400)
    assertThat(mapper.readTree(invalidTenant.contentAsString).path("code").textValue()).isEqualTo("INVALID_TENANT_HEADER")
    val mixed = mvc.perform(local(post(api)).session(session).header("X-CSRF-TOKEN", token).header("X-Tenant-Id", tenant)
      .cookie(Cookie("__Host-ritomer-session", "synthetic")).header("Authorization", "Bearer synthetic")).andReturn().response
    assertThat(mixed.status).isEqualTo(400)
    assertThat(mapper.readTree(mixed.contentAsString).path("code").textValue()).isEqualTo("AMBIGUOUS_CREDENTIALS")
    assertThat(request(api, UUID.randomUUID(), token).status).isEqualTo(403)
    val otherTenant = UUID.randomUUID()
    identity.seedMembership(DemoSeedLocalDataset.accountantActor.externalSubject, otherTenant,
      "second-tenant", "Second tenant", "ACTIVE", "ACTIVE", "ACTIVE", TenantRole.ACCOUNTANT)
    assertThat(request(api, otherTenant, token).status).isEqualTo(404)
    assertThat(request(api.replace(folder.toString(), UUID.randomUUID().toString()), tenant, token).status).isEqualTo(404)
    val outside = request(api.replace("/1000/", "/1001/"), tenant, token)
    assertThat(mapper.readTree(outside.contentAsString).at("/items/0/outcome").textValue()).isEqualTo("POLICY_BLOCK")
    val imports = context.getBean(BalanceImportTestStore::class.java)
    val snapshot = requireNotNull(imports.snapshot(tenant, folder, 1))
    imports.save(snapshot.copy(import = snapshot.import.copy(sourceFileName = "other-import.csv")))
    val wrongImport = request(api, tenant, token)
    assertThat(mapper.readTree(wrongImport.contentAsString).at("/items/0/policyBlockCode").textValue())
      .isEqualTo("OUTSIDE_ALLOWLIST_OR_PROVENANCE")
    identity.replaceRoles(DemoSeedLocalDataset.accountantActor.userId, tenant, TenantRole.REVIEWER)
    assertThat(request(api, tenant, token).status).isEqualTo(403)
    assertThat(simulator.requests).hasSize(before)
    assertThat(state.resolve("$id.spent")).doesNotExist()
    assertThat(mappings.mappings(tenant, folder)).isEmpty()
  }

  @Test fun `both SDK outcomes leave mapping free until an explicit human write`() {
    val (session, token) = login()
    val manual = "/api/closing-folders/$folder/mappings/manual"
    fun perform(req: MockHttpServletRequestBuilder) = mvc.perform(local(req).session(session)
      .header("X-CSRF-TOKEN", token).header("X-Tenant-Id", tenant)).andReturn().response
    for (scenario in listOf("suggestion", "abstention")) {
      mappings.reset()
      simulator.scenario = scenario
      val before = simulator.requests.size
      val id = ch.qamwaq.ritomer.ai.infrastructure.openai.armSimulatedTrial(state)
      val response = perform(post(api))
      assertThat(response.getHeader("X-Ritomer-Inference-Source")).isEqualTo("SIMULATOR")
      assertThat(response.getHeader("X-Ritomer-Trial-Id")).isEqualTo(id.toString())
      assertThat(response.status).isEqualTo(200)
      val item = mapper.readTree(response.contentAsString).at("/items/0")
      if (scenario == "suggestion") {
        assertThat(item.path("targetCode").textValue()).isEqualTo("BS.ASSET.CASH_AND_EQUIVALENTS")
        assertThat(item.path("evidenceCodes").map { it.textValue() }).containsExactly("ACCOUNT_LABEL", "TARGET_TAXONOMY")
      } else {
        assertThat(item.path("abstentionReasonCode").textValue()).isEqualTo("INSUFFICIENT_EVIDENCE")
        assertThat(item.path("evidenceCodes").map { it.textValue() }).containsExactly("ACCOUNT_LABEL")
      }
      assertThat(mapper.readTree(perform(get(manual)).contentAsString).path("mappings").size()).isZero()
      val chosen = "BS.ASSET.TRADE_RECEIVABLES"
      assertThat(perform(put(manual).contentType("application/json")
        .content("""{"accountCode":"1000","targetCode":"$chosen"}""")).status).isIn(200,201)
      assertThat(mapper.readTree(perform(get(manual)).contentAsString).at("/mappings/0/targetCode").textValue()).isEqualTo(chosen)
      assertThat(mapper.readTree(perform(post(api)).contentAsString).at("/items/0/preconditionBlockCode").textValue())
        .isEqualTo("ACCOUNT_ALREADY_AFFECTED")
      assertThat(simulator.requests).hasSize(before + 1)
    }
  }
}
