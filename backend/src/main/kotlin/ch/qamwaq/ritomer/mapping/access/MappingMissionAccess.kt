package ch.qamwaq.ritomer.mapping.access

import ch.qamwaq.ritomer.ai.access.MappingInferenceCandidate
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessStatus
import ch.qamwaq.ritomer.imports.access.BalanceImportAccess
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.mapping.application.ManualMappingService
import ch.qamwaq.ritomer.mapping.application.ManualMappingUpsertCommand
import ch.qamwaq.ritomer.mapping.application.ManualMappingUpsertOutcome
import ch.qamwaq.ritomer.mapping.application.ManualMappingTargetCatalog
import ch.qamwaq.ritomer.mapping.application.ManualMappingTargetGranularity
import ch.qamwaq.ritomer.mapping.application.MappingSuggestionV2Transformer
import ch.qamwaq.ritomer.mapping.application.sha256Hex
import java.util.UUID
import org.springframework.stereotype.Service

data class MissionAccount(val code: String, val label: String, val importVersion: Int)
data class MissionCatalog(val version: Int, val hash: String, val candidates: List<MappingInferenceCandidate>)
data class MissionMappingProposal(val targetCode: String, val targetLabel: String, val fingerprint: String, val evidence: List<String>)

data class AppliedMissionMapping(val id: UUID, val targetCode: String)

interface MappingMissionAccess {
  fun applyToFreeAccount(access: TenantAccessContext, folder: UUID, account: String, target: String): AppliedMissionMapping
  fun freeAccount(tenant: UUID, folder: UUID, account: String): MissionAccount?
  fun catalog(): MissionCatalog
  fun proposal(folder: UUID, account: MissionAccount, catalog: MissionCatalog, target: String): MissionMappingProposal?
}

val M2_SYNTHETIC_TENANT: UUID = UUID.fromString("036a0000-0000-4000-8000-000000000001")
val M2_SYNTHETIC_FOLDER: UUID = UUID.fromString("00480000-0000-4000-8000-000000000004")

val M4_SYNTHETIC_FOLDER: UUID = UUID.fromString("00520000-0000-4000-8000-000000000004")
val M4_SYNTHETIC_ACCOUNTS = mapOf(
  "1000" to "Banque CHF", "1100" to "Clients", "2000" to "Fournisseurs",
  "3000" to "Ventes", "1098" to "Compensation non ventilée", "1099" to "Divers sans justificatif"
)
const val M4_SOURCE_FILE = "m4-synthetic-accounts.csv"

fun interface MissionAssignmentFolders {
  fun contains(tenant: UUID, folder: UUID): Boolean

  companion object {
    val historical = MissionAssignmentFolders { tenant, folder ->
      tenant == M2_SYNTHETIC_TENANT && folder == M4_SYNTHETIC_FOLDER
    }
  }
}

@Service
class LocalMappingMissionAccess(
  private val folders: ClosingFolderAccess, private val imports: BalanceImportAccess,
  private val mappings: ManualMappingAccess, private val targets: ManualMappingTargetCatalog,
  private val manual: ManualMappingService,
  private val assignmentFolders: MissionAssignmentFolders = MissionAssignmentFolders.historical
) : MappingMissionAccess {
  override fun freeAccount(tenant: UUID, folder: UUID, account: String): MissionAccount? {
    val (source, accounts) = when {
      tenant == M2_SYNTHETIC_TENANT && folder == M2_SYNTHETIC_FOLDER -> "m2-local-bank-synthetic.csv" to mapOf("1000" to "Local Bank CHF")
      assignmentFolders.contains(tenant, folder) -> M4_SOURCE_FILE to M4_SYNTHETIC_ACCOUNTS
      else -> return null
    }
    val label = accounts[account] ?: return null
    if (folders.getRequired(tenant, folder).status != ClosingFolderAccessStatus.DRAFT) return null
    val balance = imports.findLatestImportedBalance(tenant, folder) ?: return null
    if (balance.version != 1 || balance.sourceFileName != source || balance.lines.size != accounts.size ||
        balance.lines.associate { it.accountCode to it.accountLabel } != accounts) return null
    val projection = mappings.getCurrentProjection(tenant, folder)
    if (projection.latestImportVersion != balance.version || projection.mappings.any { it.accountCode == account }) return null
    return MissionAccount(account, label, balance.version)
  }

  /** Called only inside the decision transaction, after admission under the folder lock. */
  override fun applyToFreeAccount(access: TenantAccessContext, folder: UUID, account: String, target: String): AppliedMissionMapping {
    check(assignmentFolders.contains(access.tenantId, folder) && account in M4_SYNTHETIC_ACCOUNTS)
    val written = manual.upsert(access, folder, ManualMappingUpsertCommand(account, target))
    check(written.outcome == ManualMappingUpsertOutcome.CREATED)
    val saved = mappings.getCurrentProjection(access.tenantId, folder).mappings.single { it.accountCode == account }
    check(saved.targetCode == target)
    return AppliedMissionMapping(requireNotNull(saved.id), saved.targetCode)
  }

  override fun catalog(): MissionCatalog = currentMissionCatalog(targets)

  override fun proposal(folder: UUID, account: MissionAccount, catalog: MissionCatalog, target: String): MissionMappingProposal? {
    val leaf = catalog.candidates.singleOrNull { it.code == target } ?: return null
    val item = MappingSuggestionV2Transformer.suggestion(folder, account.importVersion, catalog.version, catalog.hash, account.code, account.label, target)
    return MissionMappingProposal(leaf.code, leaf.label, item.suggestionFingerprint, item.evidenceCodes.map { it.name })
  }
}

internal fun currentMissionCatalog(catalog: ManualMappingTargetCatalog): MissionCatalog {
  val candidates = catalog.all().filter { it.selectable && !it.deprecated && it.granularity == ManualMappingTargetGranularity.LEAF }
    .map { MappingInferenceCandidate(it.code, it.label) }.sortedBy { it.code }
  val version = catalog.taxonomyVersion()
  val hash = sha256Hex(candidates.joinToString("\n", prefix = "v$version\n") { "${it.code}\t${it.label}" })
  return MissionCatalog(version, hash, candidates)
}
