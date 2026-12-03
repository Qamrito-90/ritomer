package ch.qamwaq.ritomer.mapping.access

import ch.qamwaq.ritomer.ai.access.MappingInferenceCandidate
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessStatus
import ch.qamwaq.ritomer.imports.access.BalanceImportAccess
import ch.qamwaq.ritomer.mapping.application.ManualMappingTargetCatalog
import ch.qamwaq.ritomer.mapping.application.ManualMappingTargetGranularity
import ch.qamwaq.ritomer.mapping.application.MappingSuggestionV2Transformer
import ch.qamwaq.ritomer.mapping.application.sha256Hex
import java.util.UUID
import org.springframework.stereotype.Service

data class MissionAccount(val code: String, val label: String, val importVersion: Int)
data class MissionCatalog(val version: Int, val hash: String, val candidates: List<MappingInferenceCandidate>)
data class MissionMappingProposal(val targetCode: String, val targetLabel: String, val fingerprint: String, val evidence: List<String>)

interface MappingMissionAccess {
  fun freeAccount(tenant: UUID, folder: UUID, account: String): MissionAccount?
  fun catalog(): MissionCatalog
  fun proposal(folder: UUID, account: MissionAccount, catalog: MissionCatalog, target: String): MissionMappingProposal?
}

val M2_SYNTHETIC_TENANT: UUID = UUID.fromString("036a0000-0000-4000-8000-000000000001")
val M2_SYNTHETIC_FOLDER: UUID = UUID.fromString("00480000-0000-4000-8000-000000000004")

@Service
class LocalMappingMissionAccess(
  private val folders: ClosingFolderAccess, private val imports: BalanceImportAccess,
  private val mappings: ManualMappingAccess, private val targets: ManualMappingTargetCatalog
) : MappingMissionAccess {
  override fun freeAccount(tenant: UUID, folder: UUID, account: String): MissionAccount? {
    if (tenant != M2_SYNTHETIC_TENANT || folder != M2_SYNTHETIC_FOLDER || account != "1000") return null
    if (folders.getRequired(tenant, folder).status != ClosingFolderAccessStatus.DRAFT) return null
    val balance = imports.findLatestImportedBalance(tenant, folder) ?: return null
    val line = balance.lines.singleOrNull() ?: return null
    if (balance.version != 1 || balance.sourceFileName != "m2-local-bank-synthetic.csv" ||
        line.accountCode != account || line.accountLabel != "Local Bank CHF") return null
    val projection = mappings.getCurrentProjection(tenant, folder)
    if (projection.latestImportVersion != balance.version || projection.mappings.any { it.accountCode == account }) return null
    return MissionAccount(account, line.accountLabel, balance.version)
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
