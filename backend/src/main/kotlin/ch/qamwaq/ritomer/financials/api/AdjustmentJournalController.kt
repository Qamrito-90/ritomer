package ch.qamwaq.ritomer.financials.api

import ch.qamwaq.ritomer.financials.application.*
import ch.qamwaq.ritomer.financials.infrastructure.local.LocalAdjustmentJournal
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import java.util.UUID
import org.springframework.web.bind.annotation.*

@RestController
@LocalAdjustmentJournal
@RequestMapping("/api/closing-folders/{folder}/adjustment-journal")
class AdjustmentJournalController(private val actors: TenantAccessResolver, private val journal: AdjustmentJournalService) : ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor {
  override val workspaceCapability = "JOURNAL_DRAFTS"
  @GetMapping
  fun list(@PathVariable folder: UUID) = journal.list(actors.resolveRequiredTenantAccess(), folder)

  @PutMapping("/drafts/{id}")
  fun save(@PathVariable folder: UUID, @PathVariable id: UUID, @RequestBody edit: DraftEdit) =
    journal.save(actors.resolveRequiredTenantAccess(), folder, id, edit)

  @GetMapping("/drafts/{id}/preview")
  fun preview(@PathVariable folder: UUID, @PathVariable id: UUID, @RequestParam revision: Int): JournalPreviewResponse {
    val result = journal.preview(actors.resolveRequiredTenantAccess(), folder, id, revision)
    return JournalPreviewResponse(result.basis, result.impacts.map {
      ImpactResponse(it.accountCode, it.current.toPlainString(), it.movement.toPlainString(), it.projected.toPlainString())
    })
  }
}

data class ImpactResponse(val accountCode: String, val current: String, val movement: String, val projected: String)
data class JournalPreviewResponse(val basis: ch.qamwaq.ritomer.financials.domain.AdjustmentBasis, val impacts: List<ImpactResponse>)
