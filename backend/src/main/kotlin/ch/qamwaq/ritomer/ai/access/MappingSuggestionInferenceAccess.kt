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

fun interface MappingSuggestionInferenceAccess {
  fun infer(input: MappingInferenceInput): MappingInferenceResult
}
