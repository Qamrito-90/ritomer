package ch.qamwaq.ritomer.mapping.api

import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.mapping.application.LocalPeriodProposals
import ch.qamwaq.ritomer.mapping.application.PeriodMappingProposals
import java.util.UUID
import org.springframework.web.bind.annotation.*

@RestController
@LocalPeriodProposals
@RequestMapping("/api/closing-folders/{folder}/successor/mapping-proposals")
class PeriodMappingProposalsController(private val service: PeriodMappingProposals,private val resolver: TenantAccessResolver) {
  @GetMapping
  fun read(@PathVariable folder: UUID) = service.read(resolver.resolveRequiredTenantAccess(),folder)
}
