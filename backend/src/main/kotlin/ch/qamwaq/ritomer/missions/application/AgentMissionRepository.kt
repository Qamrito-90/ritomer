package ch.qamwaq.ritomer.missions.application

import ch.qamwaq.ritomer.missions.domain.*
import java.util.UUID

interface AgentMissionRepository {
  fun <T : Any> transaction(work: () -> T): T
  fun find(scope: MissionScope, id: UUID, lock: Boolean = false): AgentMission?
  fun list(scope: MissionScope): List<AgentMission>
  fun open(tenantId: UUID): List<AgentMission>
  fun history(mission: AgentMission): List<MissionEvent>
  fun hasGrant(tenantId: UUID, trialId: UUID): Boolean
  fun create(mission: AgentMission): Boolean
  fun record(mission: AgentMission, event: MissionEvent)
}
