package ch.qamwaq.ritomer.missions.api

import ch.qamwaq.ritomer.missions.application.AgentMissionService
import ch.qamwaq.ritomer.missions.domain.MissionDecision
import jakarta.servlet.http.HttpServletRequest
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.http.CacheControl
import org.springframework.http.HttpHeaders
import org.springframework.http.ResponseEntity
import org.springframework.security.access.AccessDeniedException
import org.springframework.web.bind.annotation.*

data class StartAgentMission(val missionId: UUID)

@RestController
@Profile("local", "test", "shared-internal")
@ConditionalOnProperty(name = ["ritomer.missions.enabled"], havingValue = "true")
@RequestMapping("/api/closing-folders/{folder}/accounts/{account}/missions")
class AgentMissionController(private val service: AgentMissionService) {
  private fun <T> session(request: HttpServletRequest, work: () -> T): ResponseEntity<T> {
    if (request.getSession(false) == null || request.getHeader(HttpHeaders.AUTHORIZATION) != null)
      throw AccessDeniedException("An authenticated browser session is required.")
    return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(work())
  }
  @GetMapping
  fun list(@PathVariable folder: UUID, @PathVariable account: String, request: HttpServletRequest) =
    session(request) { service.list(folder, account) }
  @GetMapping("/{id}")
  fun detail(@PathVariable folder: UUID, @PathVariable account: String, @PathVariable id: UUID, request: HttpServletRequest) =
    session(request) { service.get(folder, account, id) }
  @PostMapping
  fun start(@PathVariable folder: UUID, @PathVariable account: String, @RequestBody body: StartAgentMission, request: HttpServletRequest) =
    session(request) { service.start(folder, account, body.missionId) }
  @PostMapping("/{id}/decisions")
  fun decide(@PathVariable folder: UUID, @PathVariable account: String, @PathVariable id: UUID, @RequestBody body: MissionDecision,
    request: HttpServletRequest) = session(request) { service.decide(folder, account, id, body) }
}
