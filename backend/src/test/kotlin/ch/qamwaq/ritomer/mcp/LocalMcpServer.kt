package ch.qamwaq.ritomer.mcp

import ch.qamwaq.ritomer.mapping.access.UnmappedAccountsTool
import ch.qamwaq.ritomer.shared.application.AppendAuditEventCommand
import ch.qamwaq.ritomer.shared.application.AuditTrail
import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.ObjectMapper
import io.modelcontextprotocol.json.jackson2.JacksonMcpJsonMapper
import io.modelcontextprotocol.server.McpServer
import io.modelcontextprotocol.server.transport.StdioServerTransportProvider
import io.modelcontextprotocol.spec.McpSchema
import java.io.InputStream
import java.io.OutputStream
import java.io.PrintStream
import java.time.Duration
import java.util.UUID
import kotlin.system.exitProcess

/** Only this synthetic test process owns STDIO. No Spring Boot startup, port or global tool scan. */
object LocalMcpServer {
  @JvmStatic
  fun main(args: Array<String>) {
    val protocol = System.out
    val diagnostics = System.err
    // SDK and framework diagnostics can contain raw JSON. Reserve both streams before loading them.
    val discard = PrintStream(OutputStream.nullOutputStream())
    System.setOut(discard)
    System.setErr(discard)
    try {
      if (args.toList() != listOf("--enable", UnmappedAccountsTool.name)) {
        diagnostics.println("MCP_DISABLED")
        exitProcess(2)
      }
      val session = SyntheticMappingSession()
      val tool = session.tool(object : AuditTrail {
        override fun append(command: AppendAuditEventCommand): UUID {
          val id = UUID.randomUUID()
          diagnostics.println("$id ${command.actorUserId} ${command.tenantId} ${command.resourceId} ${command.metadata}")
          check(!diagnostics.checkError())
          return id
        }
      })
      start(tool, System.`in`, protocol)
      // The SDK owns the input and output threads until the client closes stdin.
    } catch (_: Exception) {
      diagnostics.println("MCP_START_FAILED")
      exitProcess(1)
    }
  }

  internal fun start(tool: UnmappedAccountsTool, input: InputStream, output: OutputStream) {
    val mapper = JacksonMcpJsonMapper(ObjectMapper()
      .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
      .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
      .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES))
    val transport = StdioServerTransportProvider(mapper, input, output, 16_384)
    val definition = mapper.convertValue(UnmappedAccountsTool.definition, McpSchema.Tool::class.java)
    McpServer.sync(transport)
      .serverInfo("ritomer-local", "1.0.0")
      .jsonMapper(mapper)
      .requestTimeout(Duration.ofSeconds(5))
      // Both entry points use the same closed validator, including redacted denials and audit.
      .validateToolInputs(false)
      .toolCall(definition) { _, request ->
        when (val result = tool.call(request.arguments())) {
          is UnmappedAccountsTool.Report -> McpSchema.CallToolResult.builder()
            .isError(false).structuredContent(result).addTextContent(mapper.writeValueAsString(result)).build()
          is UnmappedAccountsTool.Refusal -> McpSchema.CallToolResult.builder()
            .isError(true).addTextContent(result.name).build()
        }
      }.build()
  }
}
