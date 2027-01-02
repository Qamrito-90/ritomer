import org.gradle.api.tasks.SourceSetContainer
import org.gradle.api.tasks.JavaExec
import org.gradle.api.tasks.testing.Test
import org.gradle.kotlin.dsl.the
import java.io.File
import java.net.URI
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.attribute.BasicFileAttributes
import java.security.MessageDigest
import javax.xml.parsers.DocumentBuilderFactory

val DB_TESTS_ENABLED_ENV = "RITOMER_DB_TESTS_ENABLED"
val DB_TEST_JDBC_URL_ENV = "RITOMER_DB_TEST_JDBC_URL"
val DB_TEST_USERNAME_ENV = "RITOMER_DB_TEST_USERNAME"
val DB_TEST_PASSWORD_ENV = "RITOMER_DB_TEST_PASSWORD"
val DB_TEST_DESTRUCTIVE_CONSENT_ENV = "RITOMER_DB_TEST_DESTRUCTIVE_CONSENT"
val DB_TEST_DATABASE = "ritomer_043b_test"
val DB_TEST_USERNAME = "ritomer_043b_test_runner"
val DB_TEST_DESTRUCTIVE_CONSENT = "TRUNCATE_RITOMER_043B_TEST"
val DB_TEST_EXPECTED_JDBC_URL = "jdbc:postgresql://127.0.0.1:15432/$DB_TEST_DATABASE"

val DB_RAIL_BUILD_ROOT_ENV = "RITOMER_DB_RAIL_BUILD_ROOT"
val DB_RAIL_CAMPAIGN_ENV = "RITOMER_DB_RAIL_CAMPAIGN"
val DB_RAIL_RUN_ID_ENV = "RITOMER_DB_RAIL_RUN_ID"
val DB_RAIL_RUN_ROOT_ENV = "RITOMER_DB_RAIL_RUN_ROOT"
val DB_RAIL_REVIEWED_OBJECT_SHA256_ENV = "RITOMER_DB_RAIL_REVIEWED_OBJECT_SHA256"
val DB_RAIL_CLUSTER_SYSTEM_IDENTIFIER_ENV = "RITOMER_DB_RAIL_CLUSTER_SYSTEM_IDENTIFIER"
val DB_RAIL_POSTMASTER_START_UNIX_MICROS_ENV = "RITOMER_DB_RAIL_POSTMASTER_START_UNIX_MICROS"
val DB_RAIL_DATABASE_OID_ENV = "RITOMER_DB_RAIL_DATABASE_OID"
val DB_RAIL_RUNNER_ROLE_OID_ENV = "RITOMER_DB_RAIL_RUNNER_ROLE_OID"
val DB_RAIL_RUNTIME_SHA256_ENV = "RITOMER_DB_RAIL_RUNTIME_SHA256"
val DB_RAIL_M12_MANIFEST_SHA256_ENV = "RITOMER_DB_RAIL_M12_MANIFEST_SHA256"
val DB_TEST_RUN_ROOT_ENV = "RITOMER_DB_TEST_RUN_ROOT"
val DB_TEST_PHASE_ENV = "RITOMER_DB_TEST_PHASE"
val DB_TEST_STORAGE_LOCAL_ROOT_ENV = "RITOMER_DB_TEST_STORAGE_LOCAL_ROOT"
val DB_TEST_APPLICATION_NAME_ENV = "RITOMER_DB_TEST_APPLICATION_NAME"

val DB_RAIL_COMMON_ENV = setOf(
  DB_RAIL_CAMPAIGN_ENV,
  DB_RAIL_BUILD_ROOT_ENV,
  DB_RAIL_RUN_ID_ENV,
  DB_RAIL_RUN_ROOT_ENV,
  DB_RAIL_REVIEWED_OBJECT_SHA256_ENV,
  DB_RAIL_CLUSTER_SYSTEM_IDENTIFIER_ENV,
  DB_RAIL_POSTMASTER_START_UNIX_MICROS_ENV,
  DB_RAIL_DATABASE_OID_ENV,
  DB_RAIL_RUNNER_ROLE_OID_ENV,
  DB_RAIL_RUNTIME_SHA256_ENV,
  DB_RAIL_M12_MANIFEST_SHA256_ENV
)
val DB_RAIL_TEST_ENV = setOf(
  DB_TESTS_ENABLED_ENV,
  DB_TEST_JDBC_URL_ENV,
  DB_TEST_USERNAME_ENV,
  DB_TEST_PASSWORD_ENV,
  DB_TEST_DESTRUCTIVE_CONSENT_ENV,
  DB_TEST_RUN_ROOT_ENV,
  DB_TEST_PHASE_ENV,
  DB_TEST_STORAGE_LOCAL_ROOT_ENV,
  DB_TEST_APPLICATION_NAME_ENV
)
val DB_RAIL_OS_ENV = setOf(
  "COMSPEC",
  "HOME",
  "JAVA_HOME",
  "LANG",
  "LC_ALL",
  "NUMBER_OF_PROCESSORS",
  "OS",
  "Path",
  "PATH",
  "PATHEXT",
  "SystemDrive",
  "SystemRoot",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "WINDIR"
)

private fun isExact043bPostgresJdbcUrl(rawValue: String?): Boolean {
  val value = rawValue ?: return false
  if (value != DB_TEST_EXPECTED_JDBC_URL) return false
  if (value.isBlank() || value != value.trim() || '%' in value || '\\' in value) return false
  if (!value.startsWith("jdbc:postgresql://")) return false

  val uri = try {
    URI(value.removePrefix("jdbc:"))
  } catch (_: Exception) {
    return false
  }
  return uri.scheme == "postgresql"
    && uri.host == "127.0.0.1"
    && uri.rawUserInfo == null
    && uri.rawQuery == null
    && uri.rawFragment == null
    && uri.rawPath == "/$DB_TEST_DATABASE"
    && uri.port == 15432
}

private fun exactEnvironmentValue(name: String): String? {
  val matchingNames = System.getenv().keys.filter { actual -> actual.equals(name, ignoreCase = true) }
  if (matchingNames.isEmpty()) return null
  if (matchingNames != listOf(name)) {
    throw GradleException("PostgreSQL rail environment variable casing is invalid.")
  }
  return System.getenv(name)
}

private fun requireNonBlankEnvironment(name: String): String =
  exactEnvironmentValue(name)?.takeIf { it.isNotBlank() }
    ?: throw GradleException("Required PostgreSQL rail environment is missing: $name")

private fun requireAbsentEnvironment(names: Set<String>) {
  val present = System.getenv().keys.filter { actual -> names.any { it.equals(actual, ignoreCase = true) } }
  if (present.isNotEmpty()) {
    throw GradleException("A forbidden PostgreSQL rail environment channel is present.")
  }
}

private fun requireClosedPostgresRailEnvironment(allowedRailNames: Set<String>) {
  val allowed = allowedRailNames.map(String::uppercase).toSet()
  val forbiddenNames = System.getenv().keys.filter { name ->
    name.startsWith("PG", ignoreCase = true) ||
      (name.startsWith("RITOMER_DB_RAIL_", ignoreCase = true) && name.uppercase() !in allowed)
  }
  if (forbiddenNames.isNotEmpty()) {
    throw GradleException("PostgreSQL rail environment contains an unexpected credential or libpq channel.")
  }
}

private fun allowlistedEnvironment(names: Set<String>): Map<String, String> {
  val normalized = names.map(String::uppercase).toSet()
  return System.getenv().filterKeys { it.uppercase() in normalized }
}

private fun postgresRailCampaign(): String = (exactEnvironmentValue("RITOMER_DB_RAIL_CAMPAIGN") ?: "B").also {
  if (it !in setOf("B", "D", "M12")) throw GradleException("PostgreSQL rail campaign is invalid.")
}

private fun requireCanonicalRailBuildRoot(configuredBuildRoot: File) {
  val runRoot = Path.of(requireNonBlankEnvironment(DB_RAIL_RUN_ROOT_ENV))
  val requestedBuildRoot = Path.of(requireNonBlankEnvironment(DB_RAIL_BUILD_ROOT_ENV))
  if (!runRoot.isAbsolute || runRoot != runRoot.normalize()) {
    throw GradleException("PostgreSQL rail run root must be absolute and normalized.")
  }
  if (!requestedBuildRoot.isAbsolute || requestedBuildRoot != requestedBuildRoot.normalize()) {
    throw GradleException("PostgreSQL rail build root must be absolute and normalized.")
  }
  if (!requestedBuildRoot.startsWith(runRoot)) {
    throw GradleException("PostgreSQL rail build root must remain under the run root.")
  }
  if (configuredBuildRoot.toPath().toAbsolutePath().normalize() != requestedBuildRoot) {
    throw GradleException("Gradle build output is not bound to the PostgreSQL rail build root.")
  }
}

private data class RailRuntimeFile(val label: String, val relativePath: String, val path: Path)

private fun postgresRailRuntimeSha256(entries: List<Pair<String, File>>): String {
  if (
    entries.isEmpty() ||
    entries.size > 2048 ||
    entries.map { it.first }.toSet().size != entries.size ||
    entries.any { (label, _) -> !label.matches(Regex("^[a-z0-9][a-z0-9/-]{0,127}$")) }
  ) {
    throw GradleException("PostgreSQL rail runtime input labels are invalid.")
  }
  val files = mutableListOf<RailRuntimeFile>()
  val structure = linkedSetOf<String>()
  fun requireBoundedInputCounts() {
    if (files.size > 20000 || structure.size > 40000) {
      throw GradleException("PostgreSQL rail runtime input file count is invalid.")
    }
  }
  entries.forEach { (label, file) ->
      val root = file.toPath().toAbsolutePath().normalize()
      if (!Files.exists(root, LinkOption.NOFOLLOW_LINKS)) {
        structure.add("M\u0000$label\u0000")
        requireBoundedInputCounts()
        return@forEach
      }
      Files.walk(root).use { paths ->
        paths.forEach { path ->
          val attributes = Files.readAttributes(
            path,
            BasicFileAttributes::class.java,
            LinkOption.NOFOLLOW_LINKS
          )
          if (attributes.isSymbolicLink || attributes.isOther) {
            throw GradleException("PostgreSQL rail runtime input contains a link or special file.")
          }
          val normalized = path.toAbsolutePath().normalize()
          val relativePath = root.relativize(normalized).toString().replace('\\', '/').ifEmpty { "." }
          if (attributes.isDirectory) {
            structure.add("D\u0000$label\u0000$relativePath\u0000")
            requireBoundedInputCounts()
          } else if (attributes.isRegularFile) {
            structure.add("F\u0000$label\u0000$relativePath\u0000")
            files.add(RailRuntimeFile(label, relativePath, normalized))
            requireBoundedInputCounts()
          } else {
            throw GradleException("PostgreSQL rail runtime input type is invalid.")
          }
        }
      }
    }
  if (files.isEmpty()) {
    throw GradleException("PostgreSQL rail runtime input file count is invalid.")
  }
  val digest = MessageDigest.getInstance("SHA-256")
  structure.sorted().forEach { record -> digest.update(record.toByteArray(Charsets.UTF_8)) }
  val buffer = ByteArray(65536)
  var totalBytes = 0L
  try {
    files.sortedWith(compareBy(RailRuntimeFile::label, RailRuntimeFile::relativePath)).forEach { input ->
      val size = Files.size(input.path)
      if (size > 536870912L) throw GradleException("PostgreSQL rail runtime input file is too large.")
      totalBytes += size
      if (totalBytes > 4294967296L) throw GradleException("PostgreSQL rail runtime input set is too large.")
      digest.update(
        "F\u0000${input.label}\u0000${input.relativePath}\u0000$size\u0000".toByteArray(Charsets.UTF_8)
      )
      Files.newInputStream(input.path).use { stream ->
        var observedBytes = 0L
        var read = stream.read(buffer)
        while (read >= 0) {
          if (read > 0) {
            observedBytes += read
            if (observedBytes > size) {
              throw GradleException("PostgreSQL rail runtime input changed while hashing.")
            }
            digest.update(buffer, 0, read)
          }
          read = stream.read(buffer)
        }
        if (observedBytes != size || Files.size(input.path) != size) {
          throw GradleException("PostgreSQL rail runtime input changed while hashing.")
        }
      }
    }
  } finally {
    buffer.fill(0)
  }
  return digest.digest().joinToString("") { byte -> "%02x".format(byte.toInt() and 0xff) }
}

private data class RailJUnitSummary(
  val classNames: Set<String>,
  val tests: Int,
  val failures: Int,
  val errors: Int,
  val skipped: Int
)

private fun readRailJUnitSummary(directory: File): RailJUnitSummary {
  val xmlFiles = directory.listFiles { file -> file.isFile && file.name.startsWith("TEST-") && file.extension == "xml" }
    ?.sortedBy(File::getName)
    ?: emptyList()
  if (xmlFiles.isEmpty()) throw GradleException("PostgreSQL rail JUnit XML is missing.")

  val factory = DocumentBuilderFactory.newInstance().apply {
    setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
    setFeature("http://xml.org/sax/features/external-general-entities", false)
    setFeature("http://xml.org/sax/features/external-parameter-entities", false)
    isXIncludeAware = false
    isExpandEntityReferences = false
  }
  val classes = linkedSetOf<String>()
  var tests = 0
  var failures = 0
  var errors = 0
  var skipped = 0
  xmlFiles.forEach { xml ->
    val root = factory.newDocumentBuilder().parse(xml).documentElement
    if (root.tagName != "testsuite") throw GradleException("Unexpected PostgreSQL rail JUnit XML root.")
    val className = root.getAttribute("name").takeIf { it.isNotBlank() }
      ?: throw GradleException("PostgreSQL rail JUnit XML class name is missing.")
    if (!classes.add(className)) throw GradleException("Duplicate PostgreSQL rail JUnit class result.")
    tests += root.getAttribute("tests").toIntOrNull()
      ?: throw GradleException("Invalid PostgreSQL rail JUnit test count.")
    failures += root.getAttribute("failures").toIntOrNull()
      ?: throw GradleException("Invalid PostgreSQL rail JUnit failure count.")
    errors += root.getAttribute("errors").toIntOrNull()
      ?: throw GradleException("Invalid PostgreSQL rail JUnit error count.")
    skipped += root.getAttribute("skipped").toIntOrNull()
      ?: throw GradleException("Invalid PostgreSQL rail JUnit skipped count.")
  }
  return RailJUnitSummary(classes, tests, failures, errors, skipped)
}

private fun requireRailJUnitSummary(
  summary: RailJUnitSummary,
  expectedClasses: Set<String>,
  expectedTests: Int
) {
  if (
    summary.classNames != expectedClasses ||
    summary.tests != expectedTests ||
    summary.failures != 0 ||
    summary.errors != 0 ||
    summary.skipped != 0
  ) {
    throw GradleException("PostgreSQL rail JUnit inventory or result count diverged.")
  }
}

plugins {
  kotlin("jvm") version "1.9.25"
  kotlin("plugin.spring") version "1.9.25"
  id("org.springframework.boot") version "3.5.11"
  id("io.spring.dependency-management") version "1.1.7"
}

group = "ch.qamwaq"
version = "0.1.0-SNAPSHOT"
description = "Ritomer backend foundation (spec 001)"

java {
  toolchain {
    languageVersion = JavaLanguageVersion.of(21)
  }
}

springBoot {
  mainClass.set("ch.qamwaq.ritomer.RitomerBackendApplicationKt")
}

repositories {
  mavenCentral()
}

extra["springModulithVersion"] = "1.4.8"

dependencies {
  implementation(platform("com.google.cloud:libraries-bom:26.71.0"))
  implementation("com.openai:openai-java:4.111.0")
  implementation("org.apache.commons:commons-csv:1.13.0")
  implementation("com.google.cloud:google-cloud-storage")
  implementation("org.springframework.boot:spring-boot-starter-actuator")
  implementation("org.springframework.boot:spring-boot-starter-jdbc")
  implementation("org.springframework.boot:spring-boot-starter-oauth2-resource-server")
  implementation("org.springframework.boot:spring-boot-starter-oauth2-client")
  implementation("org.springframework.session:spring-session-jdbc")
  implementation("org.springframework.boot:spring-boot-starter-security")
  implementation("org.springframework.boot:spring-boot-starter-validation")
  implementation("org.springframework.boot:spring-boot-starter-web")
  implementation("com.fasterxml.jackson.module:jackson-module-kotlin")
  implementation("org.flywaydb:flyway-core")
  implementation("org.jetbrains.kotlin:kotlin-reflect")
  implementation("org.springframework.modulith:spring-modulith-starter-core")

  runtimeOnly("io.micrometer:micrometer-registry-prometheus")
  runtimeOnly("org.flywaydb:flyway-database-postgresql")
  runtimeOnly("org.postgresql:postgresql")
  runtimeOnly("org.springframework.modulith:spring-modulith-actuator")
  runtimeOnly("org.springframework.modulith:spring-modulith-observability")

  testImplementation("org.springframework.boot:spring-boot-starter-test")
  testImplementation("org.jetbrains.kotlin:kotlin-test-junit5")
  testImplementation("org.springframework.modulith:spring-modulith-starter-test")
  testImplementation("org.springframework.security:spring-security-test")
  // Only the explicitly launched synthetic process speaks MCP. Keep the SDK out of bootJar.
  testImplementation(platform("io.modelcontextprotocol.sdk:mcp-bom:2.2.1"))
  testImplementation("io.modelcontextprotocol.sdk:mcp-core")
  testImplementation("io.modelcontextprotocol.sdk:mcp-json-jackson2")
  testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

dependencyManagement {
  imports {
    mavenBom("org.springframework.modulith:spring-modulith-bom:${property("springModulithVersion")}")
  }
}

kotlin {
  compilerOptions {
    freeCompilerArgs.add("-Xjsr305=strict")
  }
}

val testSourceSet = the<SourceSetContainer>()["test"]
val mainSourceSet = the<SourceSetContainer>()["main"]
val m1BPostgresRailJavaLauncher = javaToolchains.launcherFor {
  languageVersion = JavaLanguageVersion.of(21)
}
val m1BPostgresRailRuntimeClasspathFiles = providers.provider {
  testSourceSet.runtimeClasspath.files.map(File::getAbsoluteFile)
}
val m1BPostgresRailDetachedTestClassesDirs = files(providers.provider {
  testSourceSet.output.classesDirs.files.map(File::getAbsoluteFile)
})
val m1BPostgresRailDetachedRuntimeClasspath = files(m1BPostgresRailRuntimeClasspathFiles)
val m12PostgresRailManifest = layout.buildDirectory.file("m12-runtime.json")
val m12PostgresRailBinding = layout.buildDirectory.file("m12-runtime-binding.json")
val m12PostgresRailArgfile = layout.buildDirectory.file("m12-worker.args")
val m1DPostgresRailSupportOwners = setOf(
  "PostgresTestRailDBootstrap", "PostgresTestRailJdbcLogging",
  "DisposablePostgresTestDatabaseGuardInitializer", "DisposablePostgresTestDatabase",
  "DisposablePostgresTestDatabaseSupportKt", "CanonicalRuntimeConfiguration", "StartupDiagnostics",
  "StartupStage", "StartupCategory", "StartupControl", "GuardInvariantFailure", "DestructivePrimitive"
)
val m1DPostgresRailSupportRoot = layout.buildDirectory.dir("m1d-integrated-support")
val m1DPostgresRailManifest = layout.buildDirectory.file("m1d-integrated-runtime.json")
val m1DPostgresRailBinding = layout.buildDirectory.file("m1d-integrated-binding.json")
val m1DPostgresRailClasspathFiles = providers.provider {
  mainSourceSet.runtimeClasspath.files.map(File::getAbsoluteFile) + m1DPostgresRailSupportRoot.get().asFile
}
val m1DPostgresRailRuntimeInputs = providers.provider {
  m1DPostgresRailClasspathFiles.get().mapIndexed { index, file ->
    "integrated-classpath/${index.toString().padStart(5, '0')}" to file
  }
}
val m1DPostgresRailNativeWindows = System.getProperty("os.name").startsWith("Windows", ignoreCase = true)
val m1DPostgresRailLauncherInput = providers.provider {
  if (m1DPostgresRailNativeWindows) {
    "integrated-launcher-jdk" to m1BPostgresRailJavaLauncher.get().metadata.installationPath.asFile
  } else {
    // Portable compilation proves the selected runtime; the Windows operational inventory is not produced here.
    "integrated-launcher-executable" to m1BPostgresRailJavaLauncher.get().executablePath.asFile.toPath().toRealPath().toFile()
  }
}
val m1BPostgresRailRuntimeInputs = providers.provider {
  m1BPostgresRailRuntimeClasspathFiles.get().mapIndexed { index, file ->
    "classpath/${index.toString().padStart(5, '0')}" to file
  } + listOf(
    "gradle-wrapper" to file("gradle/wrapper/gradle-wrapper.jar"),
    "gradle-daemon-jdk" to File(System.getProperty("java.home")),
    "test-launcher-jdk" to m1BPostgresRailJavaLauncher.get().metadata.installationPath.asFile,
    "gradle-distribution" to requireNotNull(gradle.gradleHomeDir) {
      "Gradle home is required for PostgreSQL rail runtime binding."
    }
  ) + if (postgresRailCampaign() == "D") {
    m1DPostgresRailRuntimeInputs.get() + ("integrated-manifest" to m1DPostgresRailBinding.get().asFile)
  } else if (postgresRailCampaign() == "M12") {
    listOf("m12-launch-binding" to m12PostgresRailBinding.get().asFile)
  } else emptyList()
}

providers.environmentVariable(DB_RAIL_BUILD_ROOT_ENV).orNull
  ?.takeIf { it.isNotBlank() }
  ?.let { layout.buildDirectory.set(file(it)) }

mainSourceSet.resources.srcDir("../contracts/reference")

tasks.processResources {
  from("../contracts/ai/list-unmapped-accounts-v1.json") { into("ai") }
  from("../contracts/ai/get-balance-preparation-v1.json") { into("ai") }
  from("../evals/mapping/m4-synthetic-cases-v1.json") { into("ai") }
  from("../contracts/ai/mapping-provider-output-v1.schema.json") { into("ai") }
  from("../prompts/mapping/mapping-suggestion-system-v1.md") { into("ai") }
}

// Java, not Gradle, owns stdin/stdout. The argfile also avoids Windows command length limits.
tasks.register("prepareLocalMcp") {
  dependsOn("testClasses")
  val argsFile = layout.buildDirectory.file("local-mcp.args")
  inputs.files(testSourceSet.runtimeClasspath)
  outputs.file(argsFile)
  doLast {
    val classpath = testSourceSet.runtimeClasspath.asPath.replace('\\', '/')
    argsFile.get().asFile.writeText("-cp\n\"${classpath}\"\nch.qamwaq.ritomer.mcp.LocalMcpServer\n")
  }
}

// Inert M12 launch data. No JavaExec, SQL, runner credential or application initialization.
tasks.named("testClasses") {
  inputs.files(m1BPostgresRailDetachedRuntimeClasspath).withPropertyName("m12ClosedRuntimeInputs")
  outputs.file(m12PostgresRailManifest)
  outputs.file(m12PostgresRailBinding)
  outputs.file(m12PostgresRailArgfile)
  doLast {
    // Operational M12 manifests are Windows-only; ordinary portable compilation stays unchanged.
    if (!m1DPostgresRailNativeWindows) return@doLast
    val entries = m1BPostgresRailRuntimeClasspathFiles.get()
    val javaExecutable = m1BPostgresRailJavaLauncher.get().executablePath.asFile.absolutePath
    val jdkRoot = m1BPostgresRailJavaLauncher.get().metadata.installationPath.asFile
    val roots = entries.mapIndexed { index, file -> "classpath/${index.toString().padStart(5, '0')}" to file } +
      ("worker-jdk" to jdkRoot)
    val structure = mutableListOf<Map<String, String>>()
    val inventory = mutableListOf<Map<String, String>>()
    roots.forEach { (label, input) ->
      val root = input.toPath().toAbsolutePath().normalize()
      if (!Files.exists(root, LinkOption.NOFOLLOW_LINKS)) {
        structure += mapOf("label" to label, "relativePath" to ".", "kind" to "M")
      } else Files.walk(root).use { paths ->
        paths.sorted().forEach { path ->
          val attributes = Files.readAttributes(path, BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS)
          if (attributes.isSymbolicLink || attributes.isOther) throw GradleException("M12 runtime link rejected.")
          structure += mapOf("label" to label, "relativePath" to root.relativize(path).toString().replace('\\', '/').ifEmpty { "." },
            "kind" to if (attributes.isDirectory) "D" else "F")
          if (attributes.isRegularFile) {
            val digest = MessageDigest.getInstance("SHA-256")
            Files.newInputStream(path).use { stream ->
              val buffer = ByteArray(65536)
              while (true) { val size = stream.read(buffer); if (size < 0) break; digest.update(buffer, 0, size) }
            }
            inventory += mapOf("path" to path.toString(), "sha256" to digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) })
          }
        }
      }
    }
    val arguments = listOf("-XX:-HeapDumpOnOutOfMemoryError", "-XX:ErrorFile=" + if (m1DPostgresRailNativeWindows) "NUL" else "/dev/null",
      "-cp", entries.joinToString(File.pathSeparator) { it.absolutePath },
      "ch.qamwaq.ritomer.testsupport.PostgresTestRailM12Process", "worker")
    fun quoted(value: String) = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
    val argfileText = arguments.joinToString("\n", postfix = "\n", transform = ::quoted)
    m12PostgresRailArgfile.get().asFile.writeText(argfileText, Charsets.UTF_8)
    val manifest = linkedMapOf<String, Any>(
      "schemaVersion" to 1, "mainClass" to "ch.qamwaq.ritomer.testsupport.PostgresTestRailM12Process",
      "javaExecutablePath" to javaExecutable, "classpathEntries" to entries.map(File::getAbsolutePath),
      "runtimeInputs" to roots.map { (label, file) -> mapOf("label" to label, "path" to file.absolutePath) },
      "structure" to structure, "files" to inventory, "arguments" to arguments,
      "argfilePath" to m12PostgresRailArgfile.get().asFile.absolutePath, "argfileText" to argfileText
    )
    val json = groovy.json.JsonOutput.toJson(manifest) + "\n"
    m12PostgresRailManifest.get().asFile.writeText(json, Charsets.UTF_8)
    var binding = json
    (roots + ("build-root" to layout.buildDirectory.get().asFile)).sortedByDescending { it.second.absolutePath.length }
      .forEach { (label, file) ->
        val path = file.absolutePath
        listOf(path.replace("\\", "\\\\"), path).forEach { spelling ->
          binding = binding.replace(groovy.json.JsonOutput.toJson(spelling).removeSurrounding("\""), "<$label>")
        }
      }
    m12PostgresRailBinding.get().asFile.writeText(binding, Charsets.UTF_8)
  }
}

// Compile-only output, also available to offline checks; no operational verdict or database call.
tasks.named("testClasses") {
  inputs.files(testSourceSet.output.classesDirs).withPropertyName("m1dCompiledSupportInputs")
  inputs.files(mainSourceSet.runtimeClasspath).withPropertyName("m1dMainRuntimeInputs")
  inputs.files(m1DPostgresRailLauncherInput.map { it.second }).withPropertyName("m1dLauncherInputs")
  outputs.dir(m1DPostgresRailSupportRoot)
  outputs.file(m1DPostgresRailManifest)
  outputs.file(m1DPostgresRailBinding)
  doLast {
    val prefix = "ch/qamwaq/ritomer/testsupport/"
    val selected = mutableMapOf<String, File>()
    testSourceSet.output.classesDirs.files.forEach { root ->
      root.resolve(prefix).listFiles()?.filter { file ->
        file.isFile && file.extension == "class" &&
          file.name.removeSuffix(".class").substringBefore('$') in m1DPostgresRailSupportOwners
      }?.forEach { file ->
        if (selected.put(prefix + file.name, file) != null) {
          throw GradleException("Duplicate D support class owner.")
        }
      }
    }
    if (!m1DPostgresRailSupportOwners.all { selected.containsKey("$prefix$it.class") }) {
      throw GradleException("D bootstrap support selection is incomplete.")
    }
    val supportRoot = m1DPostgresRailSupportRoot.get().asFile
    sync {
      into(supportRoot)
      selected.toSortedMap().forEach { (relative, input) ->
        from(input) { into(relative.substringBeforeLast('/')) }
      }
    }
    val inputs = m1DPostgresRailRuntimeInputs.get() + m1DPostgresRailLauncherInput.get()
    val structure = mutableListOf<Map<String, String>>()
    val inventory = mutableListOf<Map<String, String>>()
    inputs.forEach { (label, file) ->
      val root = file.toPath().toAbsolutePath().normalize()
      if (!Files.exists(root, LinkOption.NOFOLLOW_LINKS)) {
        structure += mapOf("label" to label, "relativePath" to ".", "kind" to "M")
      } else Files.walk(root).use { paths ->
        paths.sorted().forEach { path ->
          val attributes = Files.readAttributes(path, BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS)
          if (attributes.isSymbolicLink || attributes.isOther) {
            throw GradleException("D runtime input contains a link or special file.")
          }
          structure += mapOf(
            "label" to label,
            "relativePath" to root.relativize(path).toString().replace('\\', '/').ifEmpty { "." },
            "kind" to if (attributes.isDirectory) "D" else "F"
          )
          if (attributes.isRegularFile) {
            val digest = MessageDigest.getInstance("SHA-256")
            Files.newInputStream(path).use { stream ->
              val buffer = ByteArray(65536)
              var size = stream.read(buffer)
              while (size >= 0) {
                if (size > 0) digest.update(buffer, 0, size)
                size = stream.read(buffer)
              }
            }
            inventory += mapOf("path" to path.toString(), "sha256" to digest.digest().joinToString("") {
              "%02x".format(it.toInt() and 0xff)
            })
          }
        }
      }
    }
    val manifest = linkedMapOf<String, Any>(
      "schemaVersion" to 1,
      "mainClass" to "ch.qamwaq.ritomer.testsupport.PostgresTestRailDBootstrap",
      "javaExecutablePath" to if (m1DPostgresRailNativeWindows) {
        m1BPostgresRailJavaLauncher.get().executablePath.asFile.absolutePath
      } else m1DPostgresRailLauncherInput.get().second.absolutePath,
      "classpathEntries" to m1DPostgresRailClasspathFiles.get().map(File::getAbsolutePath),
      "supportClasses" to selected.keys.sorted(),
      "runtimeInputs" to inputs.map { (label, path) -> mapOf("label" to label, "path" to path.absolutePath) },
      "structure" to structure,
      "files" to inventory,
      "seedArguments" to listOf("seed"),
      "backendArguments" to listOf("backend")
    )
    val json = groovy.json.JsonOutput.toJson(manifest) + "\n"
    m1DPostgresRailManifest.get().asFile.writeText(json, Charsets.UTF_8)
    // Preflight/Lifecycle have separate build AND Gradle cache roots. Bind each logical input label.
    var binding = json
    inputs.sortedByDescending { it.second.absolutePath.length }.forEach { (label, path) ->
      val encodedPath = groovy.json.JsonOutput.toJson(path.absolutePath).removeSurrounding("\"")
      binding = binding.replace(encodedPath, "<$label>")
    }
    m1DPostgresRailBinding.get().asFile.writeText(binding, Charsets.UTF_8)
  }
}

tasks.withType<Test>().configureEach {
  useJUnitPlatform()
}

tasks.named<Test>("test") {
  dependsOn("prepareLocalMcp")
  systemProperty("ritomer.localMcpArgs", layout.buildDirectory.file("local-mcp.args").get().asFile.absolutePath)
  // The nonproduction P1 witness tests must exercise Host with the flag set at JVM startup.
  systemProperty("jdk.httpclient.allowRestrictedHeaders", "host")
  // The browser fixture is run separately with its local identity provider and Chromium.
  if (providers.environmentVariable("RITOMER_M12_BROWSER_TEST").orNull != "true") {
    filter.excludeTestsMatching("ch.qamwaq.ritomer.identity.api.SharedOidcBrowserTest")
  }
  useJUnitPlatform {
    excludeTags("db-integration", "windows-only")
  }
}

tasks.register<Test>("windowsTest") {
  description = "Runs the mandatory Windows-only offline fixtures without a database."
  group = "verification"
  testClassesDirs = testSourceSet.output.classesDirs
  classpath = testSourceSet.runtimeClasspath
  shouldRunAfter(tasks.named("test"))
  useJUnitPlatform {
    includeTags("windows-only")
    excludeTags("db-integration")
  }
  doFirst {
    if (!System.getProperty("os.name").startsWith("Windows", ignoreCase = true)) {
      throw GradleException("windowsTest requires Windows; its mandatory fixtures must not be skipped.")
    }
  }
}

// These are text observations, not inferred causes or successful stage claims.
// Never expose the raw fixture output: it can contain synthetic secret markers.
listOf("test", "windowsTest").forEach { taskName ->
  tasks.named<Test>(taskName) {
    addTestListener(object : org.gradle.api.tasks.testing.TestListener {
      override fun beforeSuite(suite: org.gradle.api.tasks.testing.TestDescriptor) = Unit
      override fun afterSuite(suite: org.gradle.api.tasks.testing.TestDescriptor, result: org.gradle.api.tasks.testing.TestResult) = Unit
      override fun beforeTest(test: org.gradle.api.tasks.testing.TestDescriptor) = Unit
      override fun afterTest(test: org.gradle.api.tasks.testing.TestDescriptor, result: org.gradle.api.tasks.testing.TestResult) {
        if (result.resultType != org.gradle.api.tasks.testing.TestResult.ResultType.FAILURE ||
          test.className != "ch.qamwaq.ritomer.devtools.DemoSeedLocalSourceGuardTest") return
        val fixture = when (test.name.removeSuffix("()")) {
          "postgresDQuarantinePersistsWithoutProcessLockAndRejectsIncompleteRecovery" -> "QUARANTINE"
          "postgresDLifecycleOrdersDestructionAndKeepsFailedCleanupQuarantinedOnDoubles" -> "LIFECYCLE"
          "postgresDParentDeathRequiresReceiptsAndSameBootLogonNamespace" -> "PARENT_DEATH"
          "postgresRunnerArtifactScannerClassifiesSimulatedIncompleteReadAndClearsNeedle" -> "INCOMPLETE_READ_SCANNER"
          else -> return
        }
        // Bound the scan; do not traverse causes/suppressed or print descriptors.
        val failures = result.exceptions.take(4)
        val messages = failures.map { it.message.orEmpty().take(65536) }
        val truncated = result.exceptions.size > 4 || failures.any { (it.message?.length ?: 0) > 65536 }
        val markers = listOf(
          "ItemNotFoundException", "GetItemCommand", "Get-Item",
          "D_QUARANTINE_MARKER_MISSING", "D_QUARANTINE_BINDING_INVALID",
          "D_SECOND_RUN_NOT_BLOCKED", "D_QUARANTINE_RELEASED_WITHOUT_CLEANUP",
          "D_INCOMPLETE_PROVISION_ACCEPTED", "D_ZERO_OID_ACCEPTED",
          "D_CLEANUP_SQL_GUARDS_MISSING", "LIFECYCLE_LOCK_NOT_RELEASED",
          "INSUFFICIENT_RESERVE_STARTED_WORK", "RESERVE_PRIMARY_FAILURE_LOST",
          "RESERVE_FINALIZATION_ORDER_CHANGED", "RESERVE_CLEANUP_GATE_CHANGED",
          "CLEANUP_RESERVE_FAILURE_LOST", "D_LIFECYCLE_ORDER", "D_HEALTHY_NOT_PROVEN",
          "D_FAILURE_BECAME_PASS", "D_RECOVERY_REWROTE_CAMPAIGN",
          "SYNTHETIC_PARENT_START_TIMEOUT", "SYNTHETIC_PARENT_START_FAILED",
          "LIVE_ROOT_ACCEPTED", "DESCENDANT_NOT_CONFINED",
          "SYNTHETIC_PARENT_NOT_TERMINATED", "EXPECTED_JOB_ABSENCE_NOT_OBSERVED",
          "SURVIVING_DESCENDANT_ACCEPTED", "CHANGED_BOOT_LOGON_ACCEPTED",
          "ORPHAN_CONFINEMENT_ACCEPTED", "FIXTURE_ROOT_INVALID",
          "M1D_OFFLINE_GET_ITEM_NOT_FOUND", "M1D_OFFLINE_QUARANTINE_GET_ITEM_IO",
          "M1D_READINESS_TIMESTAMP_NONPOSITIVE", "M1D_READINESS_TIMESTAMP_VALID",
          "M1D_READINESS_ADMISSION_REACHED", "M1D_READINESS_CLOCK_BINDING_INVALID",
          "M1D_READINESS_DEADLINE_EXPIRED", "M1D_READINESS_STOP_UNCLASSIFIED",
          "M1D_READINESS_EFFECTS_ABSENT", "M1D_PARENT_OBSERVATION_ABSENT",
          "M1D_PARENT_PRESENT_parent-entered", "M1D_PARENT_PRESENT_functions-extracted", "M1D_PARENT_PRESENT_functions-loaded",
          "M1D_PARENT_PRESENT_phase-admitted",
          "M1D_PARENT_PRESENT_d-launch-lifecycle-BACKEND-intent.json",
          "M1D_PARENT_PRESENT_d-launch-lifecycle-BACKEND-confined.json",
          "M1D_PARENT_PRESENT_child-launched", "M1D_PARENT_PRESENT_child-entered",
          "M1D_PARENT_PRESENT_grandchild-id.txt", "M1D_PARENT_PRESENT_grand-entered",
          "M1D_PARENT_EXITED_AT_OBSERVATION", "M1D_PARENT_START_WINDOW_EXPIRED",
          "M1D_PARENT_PUBLICATION_READABLE"
        ).filter { marker -> messages.any { it.contains(marker) } }
        logger.lifecycle("M1D_CI_FAILURE_TEXT fixture=$fixture truncated=$truncated markers=${markers.joinToString(",").ifEmpty { "UNCLASSIFIED" }}")
        if (fixture == "INCOMPLETE_READ_SCANNER") {
          // The hosted runner has no XML artifact for this failure. Publish only this
          // fixture's closed observations; never print raw output or exception chains.
          val lines = messages.flatMap { it.lineSequence().map(String::trim).toList() }
          val timeout = messages.any { it.contains("offline PowerShell fixture timed out after 45 seconds") }
          logger.lifecycle("M1B_OFFLINE_FAILURE timeout=$timeout")
          val phase = "(BOOTSTRAP_ENTER|BOOTSTRAP_RETURN|AST_ENTER|AST_RETURN|AST_VALIDATED|" +
            "EXTRACTED|LOAD_ENTER|LOAD_RETURN|BODY_ENTER|ADD_TYPE_ENTER|ADD_TYPE_RETURN|" +
            "SCAN_ENTER|SCAN_RETURN|SCAN_ASSERTED|FINALIZE_ENTER|FINALIZE_RETURN)"
          val timing = Regex("M1B_OFFLINE_TIMING phase=$phase childMs=[0-9]{1,6} observedMs=[0-9]{1,6}")
          lines.filter(timing::matches).distinctBy { it.substringBefore(" childMs=") }
            .take(16).forEach { logger.lifecycle(it) }
          val process = Regex("M1B_OFFLINE_PROCESS startMs=[0-9]{1,6}")
          lines.firstOrNull(process::matches)?.let { logger.lifecycle(it) }
          val stream = Regex("M1B_OFFLINE_STREAM state=(READING|EOF|READ_FAILED) kept=([0-9]{1,5}) overflow=[01]")
          lines.firstOrNull { stream.matchEntire(it)?.groupValues?.get(2)?.toIntOrNull()?.let { kept -> kept <= 65536 } == true }
            ?.let { logger.lifecycle(it) }
        }
        if (fixture == "PARENT_DEATH") {
          // Only fixed schemas with bounded numeric fields may leave the fixture.
          val lines = messages.flatMap { it.lineSequence().map { line -> line.trim() }.toList() }
          val timeValue = "([0-9]{1,5}|MISSING|INVALID|PRE_ORIGIN|OUT_OF_RANGE)"
          val timing = Regex("M1D_PARENT_TIMING entry=$timeValue extractEnter=$timeValue extractReturn=$timeValue importEnter=$timeValue importReturn=$timeValue wait=$timeValue")
          lines.firstOrNull { line ->
            timing.matchEntire(line)?.groupValues?.drop(1)?.all { value ->
              value in setOf("MISSING", "INVALID", "PRE_ORIGIN", "OUT_OF_RANGE") ||
                value.toIntOrNull()?.let { it in 0..45000 } == true
            } == true
          }?.let { logger.lifecycle(it) }
          val bootstrap = Regex("M1D_PARENT_BOOTSTRAP stage=(EXTRACT|MODULES|IMPORT|INVALID) category=(UNEXPECTED_FAILURE|ACCESS_DENIED|IO_FAILURE|COMMAND_NOT_FOUND|MODULE_MANIFEST_UNOBSERVABLE|INVALID)")
          lines.firstOrNull(bootstrap::matches)?.let { logger.lifecycle(it) }
          val stream = Regex("M1D_PARENT_STREAM stream=(STDOUT|STDERR) state=(STOP_UNCONFIRMED|PENDING|EOF_EMPTY|EOF_NONEMPTY|LIMIT_REACHED|READ_FAULT) sampled=([0-9]{1,4}) clixml=[01] progress=[01] error=[01]")
          lines.filter { line -> stream.matchEntire(line)?.groupValues?.get(3)?.toIntOrNull()?.let { it in 0..8192 } == true }
            .distinct().take(2).forEach { logger.lifecycle(it) }
        }
      }
    })
  }
}

// Invoked only by a separately authorized supervisor for the dedicated M5 scratch cluster.
tasks.register<JavaExec>("m51SharedPostgresProbe") {
  group = "verification"
  dependsOn(tasks.testClasses)
  classpath = testSourceSet.runtimeClasspath
  mainClass.set("ch.qamwaq.ritomer.missions.SharedMissionPostgresTest")
  doFirst {
    require(System.getenv("RITOMER_M51_PROBE_ENABLED") == "true") { "Dedicated M5 qualification required." }
  }
}

tasks.register<Test>("dbIntegrationTest") {
  description = "Runs optional PostgreSQL integration tests against an explicitly configured database."
  group = "verification"
  testClassesDirs = testSourceSet.output.classesDirs
  classpath = testSourceSet.runtimeClasspath
  shouldRunAfter(tasks.named("test"))
  useJUnitPlatform {
    includeTags("db-integration")
    excludeTags("m12-process")
  }
  onlyIf {
    val enabled = System.getenv(DB_TESTS_ENABLED_ENV).equals("true", ignoreCase = true)
    if (!enabled) {
      logger.lifecycle(
        "Skipping dbIntegrationTest: set $DB_TESTS_ENABLED_ENV=true to activate the dedicated guarded database checks."
      )
    }
    enabled
  }
  doFirst {
    val jdbcUrl = System.getenv(DB_TEST_JDBC_URL_ENV)
    val username = System.getenv(DB_TEST_USERNAME_ENV)
    val consent = System.getenv(DB_TEST_DESTRUCTIVE_CONSENT_ENV)
    val passwordConfigured = System.getenv(DB_TEST_PASSWORD_ENV)?.isNotBlank() == true

    if (jdbcUrl.isNullOrBlank() || username.isNullOrBlank() || !passwordConfigured || consent.isNullOrBlank()) {
      throw GradleException(
        "dbIntegrationTest requires explicit URL, username, password and destructive consent environment variables."
      )
    }
    if (!isExact043bPostgresJdbcUrl(jdbcUrl)) {
      throw GradleException("dbIntegrationTest requires the exact unambiguous dedicated 043b PostgreSQL database path.")
    }
    if (username != DB_TEST_USERNAME) {
      throw GradleException("dbIntegrationTest requires the exact dedicated 043b PostgreSQL login role.")
    }
    if (consent != DB_TEST_DESTRUCTIVE_CONSENT) {
      throw GradleException("dbIntegrationTest requires the exact destructive-test consent value.")
    }
  }
}

val m1BPostgresRailTargetedClasses = setOf(
  "ch.qamwaq.ritomer.devtools.DemoSeedLocalAuthMeDbIntegrationTest",
  "ch.qamwaq.ritomer.devtools.DemoSeedLocalDbIntegrationTest"
)
val m1BPostgresRailFullClasses = setOf(
  "ch.qamwaq.ritomer.BalanceImportPersistenceIntegrationTest",
  "ch.qamwaq.ritomer.ControlsDbIntegrationTest",
  "ch.qamwaq.ritomer.DocumentsDbIntegrationTest",
  "ch.qamwaq.ritomer.ExportsDbIntegrationTest",
  "ch.qamwaq.ritomer.FinancialStatementsStructuredDbIntegrationTest",
  "ch.qamwaq.ritomer.FinancialSummaryDbIntegrationTest",
  "ch.qamwaq.ritomer.ManualMappingPersistenceIntegrationTest",
  "ch.qamwaq.ritomer.MappingSuggestionDecisionDbIntegrationTest",
  "ch.qamwaq.ritomer.PersistenceFoundationIntegrationTest",
  "ch.qamwaq.ritomer.WorkpapersDbIntegrationTest",
  "ch.qamwaq.ritomer.devtools.DemoSeedLocalAuthMeDbIntegrationTest",
  "ch.qamwaq.ritomer.devtools.DemoSeedLocalDbIntegrationTest"
)

val m1BPostgresRailRequiredCompiledClasses = setOf(
  "ch/qamwaq/ritomer/testsupport/PostgresTestRailJdbcLogging.class",
  "ch/qamwaq/ritomer/testsupport/DisposablePostgresTestDatabaseSupportKt.class",
  "ch/qamwaq/ritomer/devtools/DemoSeedLocalAuthMeDbIntegrationTest.class",
  "ch/qamwaq/ritomer/devtools/DemoSeedLocalDbIntegrationTest.class"
)

fun requireM1BPostgresRailCompiledClasses(relativePaths: Set<String>) {
  val classDirectories = testSourceSet.output.classesDirs.files
  val missing = relativePaths.filterNot { relativePath ->
    classDirectories.any { directory -> directory.resolve(relativePath).isFile }
  }
  if (missing.isNotEmpty()) {
    throw GradleException("Required PostgreSQL rail compiled classes are missing.")
  }
}

tasks.register("m1BPostgresRailReadiness") {
  description = "Compiles and strictly resolves the PostgreSQL rail runtime without executing tests or database code."
  group = "verification"
  dependsOn(tasks.named("testClasses"))

  doFirst {
    if (postgresRailCampaign() in setOf("D", "M12") && !m1DPostgresRailNativeWindows) {
      throw GradleException("D operational readiness requires the native Windows inventory.")
    }
    requireCanonicalRailBuildRoot(layout.buildDirectory.get().asFile)
    listOf(
      DB_RAIL_RUN_ID_ENV,
      DB_RAIL_RUN_ROOT_ENV,
      DB_RAIL_REVIEWED_OBJECT_SHA256_ENV
    ).forEach(::requireNonBlankEnvironment)
    requireAbsentEnvironment(DB_RAIL_TEST_ENV)
    requireClosedPostgresRailEnvironment(
      setOf(DB_RAIL_BUILD_ROOT_ENV, DB_RAIL_RUN_ID_ENV, DB_RAIL_RUN_ROOT_ENV, DB_RAIL_REVIEWED_OBJECT_SHA256_ENV, DB_RAIL_CAMPAIGN_ENV)
    )

    val forbiddenTasks = gradle.taskGraph.allTasks.filter { candidate ->
      candidate is Test ||
        candidate is JavaExec ||
        candidate.name in setOf(
          "bootRun",
          "dbIntegrationTest",
          "demoSeedLocal",
          "flywayClean",
          "flywayMigrate",
          "m1BPostgresRailTargeted",
          "m1BPostgresRailFull"
        )
    }
    if (forbiddenTasks.isNotEmpty()) {
      throw GradleException("PostgreSQL rail readiness task graph contains an executable database or forked-JVM task.")
    }
  }

  doLast {
    val runtimeConfiguration = configurations.named("testRuntimeClasspath").get()
    if (!runtimeConfiguration.isCanBeResolved) {
      throw GradleException("PostgreSQL rail test runtime classpath is not resolvable.")
    }
    runtimeConfiguration.incoming.artifactView {
      isLenient = false
    }.files.files
    val resolvedArtifacts = runtimeConfiguration.resolvedConfiguration.resolvedArtifacts
    val coordinates = resolvedArtifacts.map { artifact ->
      "${artifact.moduleVersion.id.group}:${artifact.name}"
    }.toSet()
    val requiredCoordinates = setOf(
      "org.flywaydb:flyway-core",
      "org.flywaydb:flyway-database-postgresql",
      "org.postgresql:postgresql"
    )
    if (!coordinates.containsAll(requiredCoordinates)) {
      throw GradleException("PostgreSQL rail runtime classpath is incomplete.")
    }
    val postgresDriverVersions = resolvedArtifacts
      .filter { artifact -> artifact.moduleVersion.id.group == "org.postgresql" && artifact.name == "postgresql" }
      .map { artifact -> artifact.moduleVersion.id.version }
      .toSet()
    if (postgresDriverVersions != setOf("42.7.10")) {
      throw GradleException("PostgreSQL rail requires the exact reviewed pgJDBC runtime version.")
    }
    requireM1BPostgresRailCompiledClasses(m1BPostgresRailRequiredCompiledClasses)
    if (postgresRailCampaign() == "M12") {
      requireM1BPostgresRailCompiledClasses(setOf(
        "ch/qamwaq/ritomer/SharedOidcSessionDbIntegrationTest.class",
        "ch/qamwaq/ritomer/testsupport/PostgresTestRailM12Process.class"
      ))
      if (!m12PostgresRailManifest.get().asFile.isFile || !m12PostgresRailArgfile.get().asFile.isFile) {
        throw GradleException("M12 compiled launch data is missing.")
      }
      val manifestHash = MessageDigest.getInstance("SHA-256").digest(m12PostgresRailManifest.get().asFile.readBytes())
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }
      logger.lifecycle("M12_RUNTIME_MANIFEST_SHA256=$manifestHash")
    }
    if (postgresRailCampaign() == "D") {
      val manifest = m1DPostgresRailManifest.get().asFile
      if (!manifest.isFile) throw GradleException("D compiled runtime manifest is missing.")
      val manifestSha256 = MessageDigest.getInstance("SHA-256").digest(manifest.readBytes())
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }
      logger.lifecycle("M1D_INTEGRATED_MANIFEST_SHA256=$manifestSha256")
    }
    val runtimeSha256 = postgresRailRuntimeSha256(m1BPostgresRailRuntimeInputs.get())
    logger.lifecycle("M1B_POSTGRES_RAIL_READINESS=PASS")
    logger.lifecycle("M1B_POSTGRES_RAIL_RUNTIME_CLASSPATH=STRICT_RESOLUTION_PASS")
    logger.lifecycle("M1B_POSTGRES_RAIL_RUNTIME_SHA256=$runtimeSha256")
    logger.lifecycle("M1B_POSTGRES_RAIL_DATABASE_EXECUTION=NONE")
  }
}

fun Test.configureM1BPostgresRailTest(
  phase: String,
  expectedClasses: Set<String>,
  expectedTests: Int
) {
  description = "Runs the isolated PostgreSQL rail $phase test phase with exact JUnit accounting."
  group = "verification"
  testClassesDirs = m1BPostgresRailDetachedTestClassesDirs
  classpath = m1BPostgresRailDetachedRuntimeClasspath
  javaLauncher.set(m1BPostgresRailJavaLauncher)
  maxParallelForks = 1
  failFast = true
  useJUnitPlatform {
    includeTags("db-integration")
  }
  reports.junitXml.required.set(true)
  reports.junitXml.outputLocation.set(layout.buildDirectory.dir("test-results/m1b-postgresql-rail/$phase"))
  reports.junitXml.includeSystemOutLog.set(false)
  reports.junitXml.includeSystemErrLog.set(false)
  reports.html.required.set(false)
  testLogging.showStandardStreams = false
  setEnvironment(allowlistedEnvironment(DB_RAIL_COMMON_ENV + DB_RAIL_TEST_ENV + DB_RAIL_OS_ENV))
  System.getenv("USERPROFILE")?.takeIf { it.isNotBlank() }?.let { systemProperty("user.home", it) }
  System.getenv("TEMP")?.takeIf { it.isNotBlank() }?.let { systemProperty("java.io.tmpdir", it) }

  doFirst {
    requireCanonicalRailBuildRoot(layout.buildDirectory.get().asFile)
    (setOf(
      DB_RAIL_RUN_ID_ENV,
      DB_RAIL_RUN_ROOT_ENV,
      DB_RAIL_REVIEWED_OBJECT_SHA256_ENV,
      DB_RAIL_CLUSTER_SYSTEM_IDENTIFIER_ENV,
      DB_RAIL_POSTMASTER_START_UNIX_MICROS_ENV,
      DB_RAIL_DATABASE_OID_ENV,
      DB_RAIL_RUNNER_ROLE_OID_ENV,
      DB_RAIL_RUNTIME_SHA256_ENV
    ) + DB_RAIL_TEST_ENV).forEach(::requireNonBlankEnvironment)
    requireClosedPostgresRailEnvironment(DB_RAIL_COMMON_ENV)
    val postmasterStartUnixMicros = requireNonBlankEnvironment(DB_RAIL_POSTMASTER_START_UNIX_MICROS_ENV)
    if (
      !postmasterStartUnixMicros.matches(Regex("\\A[1-9][0-9]{0,18}\\z")) ||
      postmasterStartUnixMicros.toLongOrNull()?.let { it > 0L } != true
    ) {
      throw GradleException("PostgreSQL rail postmaster start binding is invalid.")
    }
    if (System.getenv(DB_TESTS_ENABLED_ENV) != "true") {
      throw GradleException("PostgreSQL rail tests require exact lowercase activation.")
    }
    if (!isExact043bPostgresJdbcUrl(System.getenv(DB_TEST_JDBC_URL_ENV))) {
      throw GradleException("PostgreSQL rail tests require the exact dedicated JDBC target.")
    }
    if (System.getenv(DB_TEST_USERNAME_ENV) != DB_TEST_USERNAME) {
      throw GradleException("PostgreSQL rail tests require the exact dedicated runner role.")
    }
    if (System.getenv(DB_TEST_DESTRUCTIVE_CONSENT_ENV) != DB_TEST_DESTRUCTIVE_CONSENT) {
      throw GradleException("PostgreSQL rail tests require exact destructive consent.")
    }
    if (System.getenv(DB_TEST_PHASE_ENV) != phase) {
      throw GradleException("PostgreSQL rail test phase diverged from the selected task.")
    }
    val expectedRuntimeSha256 = requireNonBlankEnvironment(DB_RAIL_RUNTIME_SHA256_ENV)
    val actualRuntimeSha256 = postgresRailRuntimeSha256(m1BPostgresRailRuntimeInputs.get())
    if (!expectedRuntimeSha256.matches(Regex("^[0-9a-f]{64}$")) || actualRuntimeSha256 != expectedRuntimeSha256) {
      throw GradleException("PostgreSQL rail runtime inputs diverged after readiness.")
    }
    logger.lifecycle("M1B_POSTGRES_RAIL_RUNTIME_SHA256_VERIFIED=$actualRuntimeSha256")
    if (phase == "m12-qualification") {
      val manifestHash = MessageDigest.getInstance("SHA-256").digest(m12PostgresRailManifest.get().asFile.readBytes())
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }
      val expectedManifestHash = requireNonBlankEnvironment(DB_RAIL_M12_MANIFEST_SHA256_ENV)
      if (!expectedManifestHash.matches(Regex("[0-9a-f]{64}")) || manifestHash != expectedManifestHash) {
        throw GradleException("M12 launch manifest diverged after readiness.")
      }
      systemProperty("ritomer.m12.manifest.sha256", manifestHash)
    }
    val testRunRoot = Path.of(requireNonBlankEnvironment(DB_TEST_RUN_ROOT_ENV))
    val storageRoot = Path.of(requireNonBlankEnvironment(DB_TEST_STORAGE_LOCAL_ROOT_ENV))
    val expectedStorageRoot = testRunRoot.resolve("volatile").resolve(phase).resolve("local-fs")
    if (
      !testRunRoot.isAbsolute ||
      testRunRoot != testRunRoot.normalize() ||
      !storageRoot.isAbsolute ||
      storageRoot != storageRoot.normalize() ||
      storageRoot != expectedStorageRoot
    ) {
      throw GradleException("PostgreSQL rail LOCAL_FS root is not the exact run-bound phase leaf.")
    }
    val crashRoot = testRunRoot.resolve("volatile").resolve(phase)
    workingDir(crashRoot)
    jvmArgs(
      "-XX:ErrorFile=${crashRoot.resolve("hs_err_pid%p.log")}",
      "-XX:HeapDumpPath=${crashRoot.resolve("heapdump_pid%p.hprof")}",
      "-XX:-HeapDumpOnOutOfMemoryError"
    )
    val prefix = if (postgresRailCampaign() == "M12") "ritomer-m1-2" else "ritomer-m1-1${postgresRailCampaign().lowercase()}"
    val expectedApplicationName = "$prefix-${requireNonBlankEnvironment(DB_RAIL_RUN_ID_ENV)}-$phase"
    if (System.getenv(DB_TEST_APPLICATION_NAME_ENV) != expectedApplicationName) {
      throw GradleException("PostgreSQL rail application name is not run-bound.")
    }
    requireM1BPostgresRailCompiledClasses(expectedClasses.map { it.replace('.', '/') + ".class" }.toSet())
  }

  doLast {
    requireRailJUnitSummary(
      readRailJUnitSummary(reports.junitXml.outputLocation.get().asFile),
      expectedClasses,
      expectedTests
    )
    val expectedRuntimeSha256 = requireNonBlankEnvironment(DB_RAIL_RUNTIME_SHA256_ENV)
    val actualRuntimeSha256 = postgresRailRuntimeSha256(m1BPostgresRailRuntimeInputs.get())
    if (actualRuntimeSha256 != expectedRuntimeSha256) {
      throw GradleException("PostgreSQL rail runtime inputs changed during test execution.")
    }
    logger.lifecycle("M1B_POSTGRES_RAIL_${phase.uppercase()}=PASS")
    logger.lifecycle("M1B_POSTGRES_RAIL_RUNTIME_SHA256_REVALIDATED=$actualRuntimeSha256")
    logger.lifecycle("M1B_POSTGRES_RAIL_${phase.uppercase()}_CLASSES=${expectedClasses.size}")
    logger.lifecycle("M1B_POSTGRES_RAIL_${phase.uppercase()}_TESTS=$expectedTests")
  }
}

tasks.register<Test>("m1BPostgresRailTargeted") {
  configureM1BPostgresRailTest("targeted", m1BPostgresRailTargetedClasses, 13)
  filter {
    m1BPostgresRailTargetedClasses.forEach { className -> includeTestsMatching(className) }
    isFailOnNoMatchingTests = true
  }
}

tasks.register<Test>("m1BPostgresRailFull") {
  configureM1BPostgresRailTest("full", m1BPostgresRailFullClasses, 55)
  filter {
    m1BPostgresRailFullClasses.forEach { className -> includeTestsMatching(className) }
    isFailOnNoMatchingTests = true
  }
}

val m12PostgresRailQualificationClasses = setOf("ch.qamwaq.ritomer.SharedOidcSessionDbIntegrationTest")
tasks.register<Test>("m1_2PostgresRailQualification") {
  configureM1BPostgresRailTest("m12-qualification", m12PostgresRailQualificationClasses, 5)
  systemProperty("junit.jupiter.execution.parallel.enabled", "false")
  doFirst {
    if (postgresRailCampaign() != "M12") throw GradleException("M12 qualification requires campaign M12.")
  }
  filter {
    m12PostgresRailQualificationClasses.forEach { includeTestsMatching(it) }
    isFailOnNoMatchingTests = true
  }
}

gradle.taskGraph.whenReady {
  val taskNames = allTasks.map { it.name }.toSet()
  val runnerCredentialTasks = setOf("m1BPostgresRailTargeted", "m1BPostgresRailFull", "m1_2PostgresRailQualification")
  val compileOrResourceTasks = allTasks.filter { task ->
    task.name in setOf(
      "compileJava",
      "compileKotlin",
      "compileTestJava",
      "compileTestKotlin",
      "processResources",
      "processTestResources",
      "classes",
      "testClasses"
    ) || task.name.startsWith("kapt") || task.name.startsWith("ksp")
  }
  if (
    (taskNames.contains("m1BPostgresRailReadiness") || taskNames.any(runnerCredentialTasks::contains)) &&
    compileOrResourceTasks.isNotEmpty() &&
    System.getenv().keys.any { it.equals(DB_TEST_PASSWORD_ENV, ignoreCase = true) }
  ) {
    throw GradleException("PostgreSQL runner credentials must never reach compilation or resource processing.")
  }
  if (
    taskNames.any(runnerCredentialTasks::contains) &&
    providers.gradleProperty("kotlin.compiler.execution.strategy").orNull != "in-process"
  ) {
    throw GradleException("PostgreSQL rail runner tasks require in-process Kotlin compiler isolation.")
  }
  if (taskNames.any(runnerCredentialTasks::contains) && compileOrResourceTasks.isNotEmpty()) {
    throw GradleException("PostgreSQL rail runner credential tasks must not compile or process resources.")
  }
}

tasks.register<Test>("offlineMappingEval042a2") {
  description = "Runs the deterministic offline candidate mapping eval for 042a2."
  group = "verification"
  testClassesDirs = testSourceSet.output.classesDirs
  classpath = testSourceSet.runtimeClasspath
  shouldRunAfter(tasks.named("test"))
  useJUnitPlatform {
    includeTags("offline-mapping-eval-042a2")
  }
}

tasks.register<JavaExec>("demoSeedLocal") {
  description = "Runs the explicit local/test-only synthetic demo seed against a configured PostgreSQL database."
  group = "application"
  classpath = mainSourceSet.runtimeClasspath
  mainClass.set("ch.qamwaq.ritomer.devtools.DemoSeedLocalCommandKt")

  val demoSeedProfile = providers.gradleProperty("ritomerDemoSeedProfile").orElse("local")
  args("--spring.profiles.active=${demoSeedProfile.get()}")

  val demoSeedEnabled = providers.gradleProperty("ritomerDemoSeedEnabled")
  if (demoSeedEnabled.isPresent) {
    args("--ritomer.demo.seed.enabled=${demoSeedEnabled.get()}")
  }

  val demoSeedVariant = providers.gradleProperty("ritomerDemoSeedVariant")
  if (demoSeedVariant.isPresent) {
    args("--ritomer.demo.seed.variant=${demoSeedVariant.get()}")
  }
}

// Shared deployment packaging is explicit; the ordinary backend build stays Node-independent.
val bundleFrontend = providers.gradleProperty("bundleFrontend").map {
  require(it == "true" || it == "false") { "bundleFrontend must be true or false." }
  it == "true"
}.orElse(false)
tasks.named<org.springframework.boot.gradle.tasks.bundling.BootJar>("bootJar") {
  isPreserveFileTimestamps = false
  isReproducibleFileOrder = true
  inputs.property("bundleFrontend", bundleFrontend)
  if (bundleFrontend.get()) {
    val frontendDist = rootDir.resolve("../frontend/dist").toPath().toAbsolutePath().normalize()
    require(Files.isRegularFile(frontendDist.resolve("index.html"), LinkOption.NOFOLLOW_LINKS)) {
      "Run the explicit frontend build before packaging the shared JAR."
    }
    require(frontendDist.toRealPath() == frontendDist) { "Frontend bundle path must not traverse a link." }
    Files.walk(frontendDist).use { paths ->
      paths.forEach { path ->
        require(!Files.isSymbolicLink(path) && path.toRealPath().startsWith(frontendDist)) {
          "Frontend bundle contains a link or an out-of-root path."
        }
      }
    }
    inputs.dir(frontendDist)
    from(frontendDist) { into("BOOT-INF/classes/static") }
  }
}
