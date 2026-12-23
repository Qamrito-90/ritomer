package ch.qamwaq.ritomer.missions.application

import ch.qamwaq.ritomer.missions.domain.*
import java.util.UUID

/** Shared simulation only. Guards span multiple committed business transactions. */
interface SharedMissionCoordination : ch.qamwaq.ritomer.mapping.access.MissionAssignmentFolders {
  fun tenants(): List<UUID>
  fun <T : Any> guarded(tenant: UUID, mission: UUID, work: () -> T): T?
  fun owns(expected: AgentMission): Boolean
  fun consume(expected: AgentMission): Boolean
  fun receive(expected: AgentMission, result: String): Boolean
  fun evidence(expected: AgentMission): ch.qamwaq.ritomer.ai.access.SimulationEvidence
}

interface AgentMissionRepository {
  fun <T : Any> transaction(work: () -> T): T
  fun find(scope: MissionScope, id: UUID, lock: Boolean = false): AgentMission?
  fun list(scope: MissionScope): List<AgentMission>
  fun open(tenantId: UUID): List<AgentMission>
  fun history(mission: AgentMission): List<MissionEvent>
  fun hasGrant(tenantId: UUID, trialId: UUID): Boolean
  fun create(mission: AgentMission): Boolean
  /** False only when the expected guarded transition is no longer admissible. */
  fun record(mission: AgentMission, event: MissionEvent, guardedPrevious: AgentMission? = null): Boolean
}
