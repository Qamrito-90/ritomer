package ch.qamwaq.ritomer.mapping.access

import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.application.ManualMappingProjection
import ch.qamwaq.ritomer.mapping.application.ManualMappingService
import ch.qamwaq.ritomer.shared.application.AppendAuditEventCommand
import ch.qamwaq.ritomer.shared.application.AuditCorrelationContext
import ch.qamwaq.ritomer.shared.application.AuditTrail
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.time.Instant
import java.util.UUID
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import org.springframework.core.io.ClassPathResource
import org.springframework.stereotype.Service

/** Internal callers inject this published mapping API without depending on mapping.application or MCP. */
@Service
class MappingToolCatalog(
  private val mapping: ManualMappingService,
  private val resolver: TenantAccessResolver,
  private val audit: AuditTrail
) {
  fun unmappedAccounts(allowedFolders: Set<UUID>) = UnmappedAccountsTool(mapping, resolver, allowedFolders, audit)
}

/** One instance per authenticated host session. No transport or model supplies authority. */
class UnmappedAccountsTool internal constructor(
  private val mapping: ManualMappingService,
  private val resolver: TenantAccessResolver,
  allowedFolders: Set<UUID>,
  private val audit: AuditTrail
) {
  private val binding = resolver.resolveRequiredTenantAccess()
  private val folders = allowedFolders.toSet()

  sealed interface Result
  enum class Refusal : Result {
    PARAMETRES_INVALIDES, DOSSIER_INDISPONIBLE, RESULTAT_INCOHERENT, RESULTAT_TROP_VOLUMINEUX,
    SERVICE_INDISPONIBLE, LIMITE_ATTEINTE, DELAI_DEPASSE
  }

  data class Account(val accountCode: String, val accountLabel: String)
  data class Report(
    val status: String,
    val latestImportVersion: Int?,
    val unmappedCount: Int?,
    val accounts: List<Account>
  ) : Result

  private var remaining = 60
  private var revoked = false

  @Synchronized
  fun call(arguments: Map<String, *>?): Result {
    val id = (arguments?.get("closingFolderId") as? String)
      ?.takeIf { arguments.size == 1 && idPattern.matches(it) }?.let(UUID::fromString)
    val outcome = if (remaining == 0) Refusal.LIMITE_ATTEINTE else {
      remaining--
      read(id)
    }
    val success = outcome as? Report
    val event = AppendAuditEventCommand(
      tenantId = binding.tenantId, actorUserId = binding.actorUserId, actorSubject = null,
      correlation = AuditCorrelationContext(UUID.randomUUID().toString()),
      action = "TOOL_READ", resourceType = "BUSINESS_TOOL", resourceId = name,
      metadata = mapOf(
        "at" to Instant.now().toString(),
        "outcome" to (success?.status ?: (outcome as Refusal).name),
        "folder" to success?.let { id.toString() },
        "version" to success?.latestImportVersion
      )
    )
    return try {
      audit.append(event)
      outcome
    } catch (_: Exception) {
      Refusal.SERVICE_INDISPONIBLE
    }
  }

  private fun read(id: UUID?): Result {
    val access = freshAccess() ?: return Refusal.DOSSIER_INDISPONIBLE
    if (id == null) return Refusal.PARAMETRES_INVALIDES
    if (id !in folders) return Refusal.DOSSIER_INDISPONIBLE
    val read = FutureTask {
      val projection = mapping.getProjection(access, id)
      if (projection.closingFolderId == id) project(projection) else Refusal.RESULTAT_INCOHERENT
    }
    Thread.startVirtualThread(read)
    val result = try {
      read.get(2, TimeUnit.SECONDS)
    } catch (_: TimeoutException) {
      revoked = true
      read.cancel(true)
      return Refusal.DELAI_DEPASSE
    } catch (_: InterruptedException) {
      revoked = true
      read.cancel(true)
      Thread.currentThread().interrupt()
      return Refusal.SERVICE_INDISPONIBLE
    } catch (_: Exception) {
      return Refusal.DOSSIER_INDISPONIBLE
    }
    return if (freshAccess() != null) result else Refusal.DOSSIER_INDISPONIBLE
  }

  private fun freshAccess(): TenantAccessContext? {
    if (revoked) return null
    val current = try {
      resolver.resolveRequiredTenantAccess()
    } catch (_: Exception) {
      null
    }
    if (current != binding) revoked = true
    return current.takeUnless { revoked }
  }

  private fun project(p: ManualMappingProjection): Result {
    val version = p.latestImportVersion
    val mapped = p.mappings.mapTo(hashSetOf()) { it.accountCode }
    val codes = p.lines.mapTo(hashSetOf()) { it.accountCode }
    if (codes.size != p.lines.size || codes.any(String::isBlank) ||
      mapped.size != p.mappings.size || !codes.containsAll(mapped) ||
      p.summary.total != codes.size || p.summary.mapped != mapped.size ||
      p.summary.unmapped != codes.size - mapped.size
    ) return Refusal.RESULTAT_INCOHERENT

    if (version == null) {
      return if (codes.isEmpty()) Report("NO_IMPORT", null, null, emptyList()) else Refusal.RESULTAT_INCOHERENT
    }
    if (version < 1 || codes.isEmpty()) return Refusal.RESULTAT_INCOHERENT
    if (p.summary.unmapped > maxItems) return Refusal.RESULTAT_TROP_VOLUMINEUX
    val pending = p.lines.filterNot { it.accountCode in mapped }.map { Account(it.accountCode, it.accountLabel) }
    val report = Report(if (pending.isEmpty()) "COMPLETE" else "PENDING", version, pending.size, pending)
    return if (json.writeValueAsBytes(report).size <= 32_768) report else Refusal.RESULTAT_TROP_VOLUMINEUX
  }

  companion object {
    private val json = ObjectMapper()
    private val contract = ClassPathResource("ai/list-unmapped-accounts-v1.json").inputStream.use(json::readTree)
    private val idPattern = Regex(contract.at("/inputSchema/properties/closingFolderId/pattern").textValue())
    private val maxItems = contract.at("/outputSchema/properties/accounts/maxItems").intValue()
    val name: String = contract.required("name").textValue()
    val definition: JsonNode get() = contract.deepCopy()
  }
}
