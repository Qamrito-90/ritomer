package ch.qamwaq.ritomer.missions

import ch.qamwaq.ritomer.RitomerBackendApplication
import ch.qamwaq.ritomer.ai.access.*
import ch.qamwaq.ritomer.ai.infrastructure.openai.LocalMappingSimulator
import ch.qamwaq.ritomer.ai.infrastructure.openai.OpenAiMappingSuggestionAdapter
import ch.qamwaq.ritomer.devtools.DemoSeedLocalActivation
import ch.qamwaq.ritomer.devtools.DemoSeedLocalService
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardOpenOption.*
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.springframework.beans.factory.support.BeanDefinitionRegistry
import org.springframework.beans.factory.support.RootBeanDefinition
import org.springframework.boot.builder.SpringApplicationBuilder
import org.springframework.context.ApplicationContextInitializer
import org.springframework.context.ConfigurableApplicationContext

/** Separate test jar. No campaign hooks or HTTP controls are shipped in the application jar. */
object AgentMissionCampaignFixture {
  @JvmStatic fun main(args: Array<String>) {
    if (args.size == 2 && args[0] == "m4-v12") {
      AgentMissionMappingDbIntegrationTest.checkV12(args[1].toLong())
      return
    }
    if (args.contentEquals(arrayOf("inspect"))) {
      val loader = AgentMissionCampaignFixture::class.java.classLoader
      listOf(RitomerBackendApplication::class.java.name, LocalMappingSimulator::class.java.name,
        OpenAiMappingSuggestionAdapter::class.java.name).forEach { Class.forName(it, false, loader) }
      check(loader.getResource("db/m3-local/V12__agent_missions.sql") != null)
      check(loader.getResource("db/migration/V11__m1_2_oidc_identity_and_jdbc_sessions.sql") != null)
      check(loader.getResource("db/m4-local/V28__mission_mapping_decision.sql") != null)
      Class.forName(AgentMissionMappingDbIntegrationTest::class.java.name, false, loader)
      println("M3_FIXTURE_LINKAGE_OK")
      return
    }
    require(args.size == 3)
    val (mode, directory, phase) = args
    val root = Path.of(directory).toRealPath()
    require(root == Path.of("C:/dev/ritomer/out/m3-050-campaign").toAbsolutePath().normalize())
    require(phase in setOf("normal","before-consume","after-consume","after-receipt"))
    if (mode == "peer") {
      val server = HttpServer.create(InetSocketAddress("127.0.0.1", 18048), 0)
      LocalMappingSimulator(server) { id, hash ->
        val trial = UUID.fromString(id)
        Files.writeString(root.resolve("$trial.observed"), hash+"\n", CREATE, APPEND)
        if (Files.exists(root.resolve("$trial.hold"))) {
          val until = System.nanoTime()+TimeUnit.SECONDS.toNanos(25)
          while (Files.exists(root.resolve("$trial.hold")) && System.nanoTime()<until) Thread.sleep(50)
        }
      }.use {
        Files.createFile(root.resolve("peer-ready"))
        CountDownLatch(1).await()
      }
      return
    }
    require(mode =="backend" || mode =="seed")
    val initializer = ApplicationContextInitializer<ConfigurableApplicationContext> { context ->
      val registry = context.beanFactory as BeanDefinitionRegistry
      val definition = RootBeanDefinition(MissionSimulationAccess::class.java)
      definition.isPrimary = true
      definition.setInstanceSupplier {
        val delegate = context.getBean(OpenAiMappingSuggestionAdapter::class.java)
        object : MissionSimulationAccess by delegate {
          override fun simulate(input: MappingInferenceInput, grant: SimulationGrant, dispatch: (() -> Boolean) -> Boolean): MappingInferenceAttempt {
            fun barrier(point: String) {
              if (phase != point) return
              Files.createFile(root.resolve("${grant.trialId}.$point"))
              check(CountDownLatch(1).await(40, TimeUnit.SECONDS)) { "Campaign did not stop its owned JVM." }
            }
            barrier("before-consume")
            val attempt = delegate.simulate(input, grant, dispatch)
            barrier("after-receipt")
            return attempt
          }
        }
      }
      registry.registerBeanDefinition("campaignSimulationObserver", definition)
    }
    if (mode =="seed") DemoSeedLocalActivation.from(org.springframework.core.env.StandardEnvironment()).requireEnabled()
    val app = SpringApplicationBuilder(RitomerBackendApplication::class.java).initializers(initializer)
    val context = app.run()
    if (mode =="seed") {
      context.use { it.getBean(DemoSeedLocalService::class.java).seed() }
    } else {
      Files.createFile(root.resolve("backend-ready"))
    }
  }
}
