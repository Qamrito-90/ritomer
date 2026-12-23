package ch.qamwaq.ritomer.ai.access

/** One synthetic account and the public selectable catalogue. No folder or tenant identifiers cross this port. */
data class MappingInferenceInput(
  val accountCode: String,
  val sanitizedAccountLabel: String,
  val candidates: List<MappingInferenceCandidate>
)

data class MappingInferenceCandidate(val code: String, val label: String)

sealed interface MappingInferenceResult {
  data class Suggestion(val targetCode: String) : MappingInferenceResult
  data class Abstention(val reason: AbstentionReason) : MappingInferenceResult
  data object Invalid : MappingInferenceResult
  data object Timeout : MappingInferenceResult
  data object Unavailable : MappingInferenceResult
}

enum class AbstentionReason {
  OUT_OF_SCOPE, CONFLICTING_SIGNALS, INSUFFICIENT_EVIDENCE, TAXONOMY_GAP, AMBIGUOUS_TARGET
}

enum class MappingInferenceSource { SIMULATOR, OPENAI_EU, OPENAI_GLOBAL }

data class MappingInferenceAttempt(
  val result: MappingInferenceResult,
  val source: MappingInferenceSource? = null,
  val trialId: java.util.UUID? = null
)

/** Local operator authorization. The identifier stays outside the SDK payload. */
data class SimulationGrant(val trialId: java.util.UUID, val requestSha256: String)

enum class SimulationEvidence { UNUSED, CONSUMED, RECEIPT, UNCERTAIN }

interface MissionSimulationAccess {
  fun grantFor(input: MappingInferenceInput): SimulationGrant? = currentGrant()
  fun currentGrant(): SimulationGrant?
  fun inspect(grant: SimulationGrant): SimulationEvidence
  fun simulate(input: MappingInferenceInput, grant: SimulationGrant, dispatch: (() -> Boolean) -> Boolean): MappingInferenceAttempt
}

fun interface MappingSuggestionInferenceAccess {
  fun infer(input: MappingInferenceInput): MappingInferenceAttempt
}
