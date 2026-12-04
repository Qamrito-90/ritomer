package ch.qamwaq.ritomer.financials

import ch.qamwaq.ritomer.financials.infrastructure.local.AdjustmentJournalLocalConfiguration
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import org.springframework.mock.env.MockEnvironment

class AdjustmentJournalActivationTest {
  @Test
  fun `noncanonical activation fails before singleton or datasource initialization`() {
    for (flag in listOf("ritomer.missions.enabled", "ritomer.journal.enabled", "ritomer.closing-missions.enabled")) {
      val initializations = java.util.concurrent.atomic.AtomicInteger()
      org.springframework.boot.test.context.runner.ApplicationContextRunner()
        .withUserConfiguration(ch.qamwaq.ritomer.missions.infrastructure.local.CombinedMissionEnvironment::class.java)
        .withPropertyValues("$flag=off")
        .withBean("connectionProbe", String::class.java, java.util.function.Supplier { initializations.incrementAndGet(); "initialized" })
        .run { context ->
          assertThat(context.startupFailure).hasMessageContaining(flag)
          assertThat(initializations.get()).isZero()
        }
    }
  }

  @Test
  fun `transactional journal can be proxied by Spring`() {
    val type = ch.qamwaq.ritomer.financials.application.AdjustmentJournalService::class.java
    assertThat(java.lang.reflect.Modifier.isFinal(type.modifiers)).isFalse()
    val factory = org.springframework.aop.framework.ProxyFactory()
    factory.setTargetClass(type)
    factory.isProxyTargetClass = true
    assertThat(factory.proxy).isInstanceOf(type)
    val attributes = org.springframework.transaction.annotation.AnnotationTransactionAttributeSource()
    val save = type.methods.single { it.name=="save" }
    assertThat(attributes.getTransactionAttribute(save,type)?.isReadOnly).isFalse()
    val list = type.methods.single { it.name=="list" }
    assertThat(attributes.getTransactionAttribute(list,type)?.isReadOnly).isTrue()
  }

  @Test
  fun `journal only accepts its own loopback database without credentials or connection options`() {
    val allowed = "jdbc:postgresql://127.0.0.1:55432/ritomer_ux_journal"
    assertThat(AdjustmentJournalLocalConfiguration.isJournalTarget(allowed)).isTrue()
    listOf(allowed.replace("55432","5432"),allowed.replace("55432","15450"),allowed.replace("127.0.0.1","remote"),
      allowed.replace("ritomer_ux_journal","postgres"),"$allowed?currentSchema=other","$allowed#other",allowed.replace("//","//user@"))
      .forEach { assertThat(AdjustmentJournalLocalConfiguration.isJournalTarget(it)).isFalse() }
    val env = MockEnvironment()
    env.setActiveProfiles("local","test")
    assertThatThrownBy { AdjustmentJournalLocalConfiguration(env) }.isInstanceOf(IllegalArgumentException::class.java)
    env.setActiveProfiles("local")
    env.setProperty("ritomer.missions.enabled","true")
    assertThatThrownBy { AdjustmentJournalLocalConfiguration(env) }.isInstanceOf(IllegalArgumentException::class.java)
    env.setProperty("ritomer.closing-missions.enabled","true")
    AdjustmentJournalLocalConfiguration(env)
    for (method in listOf("journalLocations","journalMigration")) {
      val condition = AdjustmentJournalLocalConfiguration::class.java.declaredMethods.single { it.name == method }
        .getAnnotation(org.springframework.boot.autoconfigure.condition.ConditionalOnProperty::class.java)
      assertThat(condition.name).containsExactly("ritomer.missions.enabled")
      assertThat(condition.havingValue).isEqualTo("false")
      assertThat(condition.matchIfMissing).isTrue()
    }
  }
}
