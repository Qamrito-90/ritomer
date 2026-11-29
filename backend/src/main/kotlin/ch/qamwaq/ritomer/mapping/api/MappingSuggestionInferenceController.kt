package ch.qamwaq.ritomer.mapping.api

import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.application.MappingSuggestionInferenceService
import jakarta.servlet.http.HttpServletRequest
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.http.HttpHeaders
import org.springframework.http.ResponseEntity
import org.springframework.security.access.AccessDeniedException
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@Profile("local", "test")
@ConditionalOnProperty(name = ["ritomer.security.session.enabled"], havingValue = "true")
class MappingSuggestionInferenceController(
  private val access: TenantAccessResolver,
  private val inference: MappingSuggestionInferenceService
) {
  @PostMapping("/api/closing-folders/{closingFolderId}/mappings/suggestions-v2/accounts/{accountCode}/generate")
  fun request(@PathVariable closingFolderId: UUID, @PathVariable accountCode: String,
              request: HttpServletRequest): ResponseEntity<MappingSuggestionsV2ReadModelResponse> {
    if (request.getSession(false) == null || request.getHeader(HttpHeaders.AUTHORIZATION) != null) {
      throw AccessDeniedException("An authenticated browser session is required.")
    }
    val result = inference.request(access.resolveRequiredTenantAccess(), closingFolderId, accountCode)
    val http = ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
    result.attempt?.let { attempt ->
      if (attempt.source != null && attempt.trialId != null) {
        http.header("X-Ritomer-Inference-Source", attempt.source.name)
        http.header("X-Ritomer-Trial-Id", attempt.trialId.toString())
      }
    }
    return http.body(result.model.toResponse())
  }
}
