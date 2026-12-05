package ch.qamwaq.ritomer.missions.domain

import java.time.Instant
import java.util.UUID

data class MissionScope(val tenantId: UUID, val folderId: UUID, val actorId: UUID, val accountCode: String, val role: String = "ACCOUNTANT")
enum class MissionStatus {
  RUNNING, WAITING, AGREED, APPLIED, REJECTED, CANCELLED, EXPIRED, INTERRUPTED, UNKNOWN_RESULT, UNAVAILABLE, STALE, ABSTAINED;
  fun open() = this == RUNNING || this == WAITING
}

data class Proposal(val id: UUID, val version: Int, val fingerprint: String, val accountLabel: String,
  val targetCode: String, val targetLabel: String, val evidence: List<String>, val importVersion: Int,
  val taxonomyVersion: Int, val taxonomyHash: String)

data class AgentMission(
  val id: UUID, val scope: MissionScope, val startedAt: Instant, val deadline: Instant,
  val objective: String = "Préparer une proposition pour le compte 1000",
  val status: MissionStatus = MissionStatus.RUNNING, val revision: Int = 1,
  val maxReads: Int = 2, val reads: Int = 0, val maxAttempts: Int = 1, val attempts: Int = 0,
  val externalBudgetUsd: Int = 0, val externalSpentUsd: Int = 0,
  val trialId: UUID? = null, val requestSha256: String? = null, val proposal: Proposal? = null,
  val decisionMode: DecisionMode = DecisionMode.REVIEW_ONLY, val receipt: DecisionReceipt? = null
)
data class MissionEvent(val revision: Int, val at: Instant, val action: String, val actorId: UUID?,
  val proposalId: UUID?, val proposalVersion: Int?, val receipt: DecisionReceipt? = null)
data class MissionView(val mission: AgentMission, val history: List<MissionEvent>)
enum class DecisionMode { REVIEW_ONLY, ASSIGNMENT }
enum class ReviewAction { AGREE, ACCEPT, CORRECT, REJECT, CANCEL }

/** The run and terminal revision identify this immutable decision in its scoped event stream. */
data class DecisionReceipt(
  val action: ReviewAction, val baseRevision: Int, val proposalId: UUID, val proposalVersion: Int,
  val fingerprint: String, val proposedTarget: String, val correctedTarget: String?,
  val appliedTarget: String?, val mappingId: UUID?, val actorId: UUID, val at: Instant
)
data class MissionDecision(val action: ReviewAction, val revision: Int, val proposalId: UUID?, val proposalVersion: Int?, val targetCode: String? = null)
