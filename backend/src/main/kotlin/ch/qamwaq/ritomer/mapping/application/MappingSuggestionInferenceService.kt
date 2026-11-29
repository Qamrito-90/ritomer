package ch.qamwaq.ritomer.mapping.application

import ch.qamwaq.ritomer.ai.access.MappingInferenceAttempt
import ch.qamwaq.ritomer.ai.access.MappingInferenceCandidate
import ch.qamwaq.ritomer.ai.access.MappingInferenceInput
import ch.qamwaq.ritomer.ai.access.MappingInferenceResult
import ch.qamwaq.ritomer.ai.access.MappingSuggestionInferenceAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccess
import ch.qamwaq.ritomer.closing.access.ClosingFolderAccessStatus
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.imports.access.BalanceImportAccess
import ch.qamwaq.ritomer.mapping.access.ManualMappingAccess
import java.util.UUID
import org.springframework.beans.factory.ObjectProvider
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service

data class MappingInferenceResponse(val model: MappingSuggestionsV2ReadModel, val attempt: MappingInferenceAttempt?)

@Service
@Profile("local", "test")
@ConditionalOnProperty(name = ["ritomer.security.session.enabled"], havingValue = "true")
class MappingSuggestionInferenceService(
  private val folders: ClosingFolderAccess,
  private val imports: BalanceImportAccess,
  private val mappings: ManualMappingAccess,
  private val catalog: ManualMappingTargetCatalog,
  private val adapter: ObjectProvider<MappingSuggestionInferenceAccess>
) {
  fun request(access: TenantAccessContext, folderId: UUID, accountCode: String): MappingInferenceResponse {
    if ("ACCOUNTANT" !in access.effectiveRoles) throw AccessDeniedException("Accountant role required.")
    val folder = folders.getRequired(access.tenantId, folderId)
    val candidates = catalog.all().filter { it.selectable && !it.deprecated && it.granularity == ManualMappingTargetGranularity.LEAF }
      .map { MappingInferenceCandidate(it.code, it.label) }.sortedBy { it.code }
    val version = catalog.taxonomyVersion()
    val hash = sha256Hex(candidates.joinToString("\n", prefix = "v$version\n") { "${it.code}\t${it.label}" })
    fun response(item: MappingSuggestionV2Item, importVersion: Int? = null, attempt: MappingInferenceAttempt? = null) =
      MappingInferenceResponse(MappingSuggestionsV2ReadModel(MAPPING_SUGGESTION_V2_SCHEMA_VERSION, folderId, importVersion, version, hash, listOf(item)), attempt)
    val blocked = MappingSuggestionV2Transformer.policyBlock(MappingSuggestionV2PolicyBlockCode.OUTSIDE_ALLOWLIST_OR_PROVENANCE)
    if (access.tenantId != DEMO_TENANT || folderId != DEMO_FOLDER || folder.status != ClosingFolderAccessStatus.DRAFT ||
      accountCode != "1000" || candidates.size != 24) return response(blocked)

    val latest = imports.findLatestImportedBalance(access.tenantId, folderId)
    val line = latest?.lines?.singleOrNull()
    if (latest == null || latest.version != 1 || latest.sourceFileName != "m2-local-bank-synthetic.csv" ||
      line == null || line.accountCode != accountCode || line.accountLabel != "Local Bank CHF") return response(blocked)

    fun precondition(): MappingSuggestionV2Item? {
      val projection = mappings.getCurrentProjection(access.tenantId, folderId)
      if (projection.latestImportVersion != latest.version) {
        return MappingSuggestionV2Transformer.requestPreconditionBlock(MappingSuggestionV2PreconditionBlockCode.STALE_IMPORT)
      }
      if (projection.mappings.any { it.accountCode == accountCode }) {
        return MappingSuggestionV2Transformer.accountPreconditionBlock(accountCode, line.accountLabel,
          MappingSuggestionV2PreconditionBlockCode.ACCOUNT_ALREADY_AFFECTED)
      }
      return null
    }

    precondition()?.let { return response(it, latest.version) }
    val provider = adapter.ifAvailable ?: return response(MappingSuggestionV2BatchUnavailable, latest.version)
    val attempt = provider.infer(MappingInferenceInput(accountCode, line.accountLabel, candidates))
    // Keep a human edit made while inference was running authoritative.
    precondition()?.let { return response(it, latest.version, attempt) }
    val item = when (val result = attempt.result) {
      is MappingInferenceResult.Suggestion -> if (candidates.any { it.code == result.targetCode }) {
        MappingSuggestionV2Transformer.suggestion(folderId, latest.version, version, hash, accountCode, line.accountLabel, result.targetCode)
      } else invalid(accountCode, line.accountLabel, MappingSuggestionV2InvalidReasonCode.TARGET_UNKNOWN)
      is MappingInferenceResult.Abstention -> MappingSuggestionV2Abstention(accountCode, line.accountLabel,
        MappingSuggestionV2AbstentionReasonCode.valueOf(result.reason.name), listOf(MappingSuggestionV2EvidenceCode.ACCOUNT_LABEL))
      MappingInferenceResult.Invalid -> invalid(accountCode, line.accountLabel, MappingSuggestionV2InvalidReasonCode.SCHEMA_INVALID)
      MappingInferenceResult.Timeout -> MappingSuggestionV2RequestTimeout
      MappingInferenceResult.Unavailable -> MappingSuggestionV2BatchUnavailable
    }
    return response(item, latest.version, attempt)
  }

  private fun invalid(code: String, label: String, reason: MappingSuggestionV2InvalidReasonCode) =
    MappingSuggestionV2InvalidModelOutput(code, label, listOf(reason))

  private companion object {
    val DEMO_TENANT: UUID = UUID.fromString("036a0000-0000-4000-8000-000000000001")
    val DEMO_FOLDER: UUID = UUID.fromString("00480000-0000-4000-8000-000000000004")
  }
}
