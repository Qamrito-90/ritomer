package ch.qamwaq.ritomer.mapping.access

import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead
import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead.Refusal as Denied
import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead.Success
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.application.ManualMappingProjection
import ch.qamwaq.ritomer.mapping.application.ManualMappingService
import ch.qamwaq.ritomer.shared.application.AuditTrail
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.util.UUID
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
  resolver: TenantAccessResolver,
  allowedFolders: Set<UUID>,
  audit: AuditTrail
) {
  private val session = AuthorizedFolderRead(resolver, allowedFolders, audit, name)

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

  fun call(arguments: Map<String, *>?): Result {
    val folder = (arguments?.get("closingFolderId") as? String)
      ?.takeIf { arguments.size == 1 && idPattern.matches(it) }?.let(UUID::fromString)
    val result = session.call(folder) { access, id ->
      val projection = mapping.getProjection(access, id)
      if (projection.closingFolderId == id) project(projection) else Denied.RESULTAT_INCOHERENT
    }
    // Preserve the public M6.1 Kotlin result types as well as the wire contract.
    return when (result) {
      is Success -> result.report
      is Denied -> Refusal.valueOf(result.name)
    }
  }

  private fun project(p: ManualMappingProjection): AuthorizedFolderRead.Outcome<Report> {
    val version = p.latestImportVersion
    val mapped = p.mappings.mapTo(hashSetOf()) { it.accountCode }
    val codes = p.lines.mapTo(hashSetOf()) { it.accountCode }
    if (codes.size != p.lines.size || codes.any(String::isBlank) ||
      mapped.size != p.mappings.size || !codes.containsAll(mapped) ||
      p.summary.total != codes.size || p.summary.mapped != mapped.size ||
      p.summary.unmapped != codes.size - mapped.size
    ) return Denied.RESULTAT_INCOHERENT

    if (version == null) {
      return if (codes.isEmpty()) success(Report("NO_IMPORT", null, null, emptyList())) else Denied.RESULTAT_INCOHERENT
    }
    if (version < 1 || codes.isEmpty()) return Denied.RESULTAT_INCOHERENT
    if (p.summary.unmapped > maxItems) return Denied.RESULTAT_TROP_VOLUMINEUX
    val pending = p.lines.filterNot { it.accountCode in mapped }.map { Account(it.accountCode, it.accountLabel) }
    val report = Report(if (pending.isEmpty()) "COMPLETE" else "PENDING", version, pending.size, pending)
    return if (json.writeValueAsBytes(report).size <= 32_768) success(report) else Denied.RESULTAT_TROP_VOLUMINEUX
  }

  private fun success(report: Report) = Success(report, report.latestImportVersion, report.status)

  companion object {
    private val json = ObjectMapper()
    private val contract = ClassPathResource("ai/list-unmapped-accounts-v1.json").inputStream.use(json::readTree)
    private val idPattern = Regex(contract.at("/inputSchema/properties/closingFolderId/pattern").textValue())
    private val maxItems = contract.at("/outputSchema/properties/accounts/maxItems").intValue()
    val name: String = contract.required("name").textValue()
    val definition: JsonNode get() = contract.deepCopy()
  }
}
