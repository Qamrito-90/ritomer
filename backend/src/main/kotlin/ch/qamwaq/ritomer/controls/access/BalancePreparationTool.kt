package ch.qamwaq.ritomer.controls.access

import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessStatus
import ch.qamwaq.ritomer.controls.application.ClosingControls
import ch.qamwaq.ritomer.controls.application.ControlsNextActionCode
import ch.qamwaq.ritomer.controls.application.ControlsService
import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead
import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead.Outcome
import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead.Refusal.RESULTAT_INCOHERENT
import ch.qamwaq.ritomer.identity.access.AuthorizedFolderRead.Success
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.shared.application.AuditTrail
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.util.UUID
import org.springframework.core.io.ClassPathResource
import org.springframework.stereotype.Service

@Service
class ControlsToolCatalog(
  private val controls: ControlsService,
  private val resolver: TenantAccessResolver,
  private val audit: AuditTrail
) {
  fun balancePreparation(allowedFolders: Set<UUID>) =
    BalancePreparationTool(controls, resolver, allowedFolders, audit)
}

/** The host grants folder scope. Only the four fields of Report can leave this module on success. */
class BalancePreparationTool internal constructor(
  private val controls: ControlsService,
  resolver: TenantAccessResolver,
  allowedFolders: Set<UUID>,
  audit: AuditTrail
) {
  private val session = AuthorizedFolderRead(resolver, allowedFolders, audit, name)

  data class Mapping(val total: Int, val unmapped: Int)
  data class Report(
    val closingFolderStatus: String,
    val latestImportVersion: Int?,
    val mapping: Mapping?,
    val nextAction: String?
  )

  fun call(arguments: Map<String, *>?): Outcome<Report> {
    val folder = (arguments?.get("closingFolderId") as? String)
      ?.takeIf { arguments.size == 1 && idPattern.matches(it) }?.let(UUID::fromString)
    return session.call(folder) { access, id ->
      val view = controls.getControls(access, id)
      if (view.closingFolderId == id) project(view) else RESULTAT_INCOHERENT
    }
  }

  private fun project(view: ClosingControls): Outcome<Report> {
    val version = view.latestImportVersion
    val counts = view.mappingSummary
    val step = view.nextAction
    val archived = view.closingFolderStatus == ClosingFolderAccessStatus.ARCHIVED
    if (view.latestImportPresent != (version != null) ||
      counts.unmapped !in 0..counts.total || counts.mapped != counts.total - counts.unmapped ||
      counts.unmapped != view.unmappedAccounts.size ||
      (version == null && counts.total != 0) || (version != null && (version < 1 || counts.total == 0)) ||
      (step != null && step.actionable == archived)
    ) return RESULTAT_INCOHERENT

    // Verify the supplied step against the response contract. Never infer or grant a permission.
    val consistent = when (step?.code) {
      ControlsNextActionCode.IMPORT_BALANCE -> version == null
      ControlsNextActionCode.COMPLETE_MANUAL_MAPPING -> counts.unmapped > 0
      null -> version != null && counts.unmapped == 0
    }
    if (!consistent) return RESULTAT_INCOHERENT
    val report = Report(
      view.closingFolderStatus.name, version,
      version?.let { Mapping(counts.total, counts.unmapped) },
      step?.takeIf { it.actionable }?.code?.name
    )
    return Success(report, version)
  }

  companion object {
    private val contract = ClassPathResource("ai/get-balance-preparation-v1.json").inputStream.use {
      ObjectMapper().readTree(it)
    }
    private val idPattern = Regex(contract.at("/inputSchema/properties/closingFolderId/pattern").textValue())
    val name: String = contract.required("name").textValue()
    val definition: JsonNode get() = contract.deepCopy()
  }
}
