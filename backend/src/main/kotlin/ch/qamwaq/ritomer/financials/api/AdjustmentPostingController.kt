package ch.qamwaq.ritomer.financials.api

import ch.qamwaq.ritomer.financials.application.*
import ch.qamwaq.ritomer.financials.infrastructure.local.LocalAdjustmentJournal
import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import java.util.UUID
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.web.bind.annotation.*

@RestController
@LocalAdjustmentJournal
@ConditionalOnProperty(name=["ritomer.journal.posting-commands.enabled"],havingValue="true")
@RequestMapping("/api/closing-folders/{folder}/adjustment-journal")
class AdjustmentPostingController(private val actors: TenantAccessResolver, private val journal: AdjustmentJournalService) : ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor {
  override val workspaceCapability = "JOURNAL_POSTINGS"
  @GetMapping("/history")
  fun history(@PathVariable folder: UUID) = journal.history(actors.resolveRequiredTenantAccess(), folder)

  @GetMapping("/preparation-basis")
  fun preparation(@PathVariable folder: UUID): PreparationResponse {
    val actor = actors.resolveRequiredTenantAccess()
    return PreparationResponse(journal.preparationBasis(actor, folder), journal.preparationHistory(actor, folder).lastOrNull(),journal.dispositions(actor,folder))
  }

  @PostMapping("/postings/preview")
  fun preview(@PathVariable folder: UUID, @RequestBody intent: PostingIntent): ConfirmablePreview {
    val preview = journal.previewPosting(actors.resolveRequiredTenantAccess(), folder, intent)
    return ConfirmablePreview(preview.hash, JournalPreviewResponse(preview.simulation.basis,preview.simulation.impacts.map {
      ImpactResponse(it.accountCode,it.current.toPlainString(),it.movement.toPlainString(),it.projected.toPlainString())
    }))
  }

  @PostMapping("/postings")
  fun post(@PathVariable folder: UUID, @RequestBody command: PostingCommand) =
    journal.post(actors.resolveRequiredTenantAccess(),folder,command.intent,command.commandId,command.previewHash)

  @PostMapping("/preparations")
  fun prepare(@PathVariable folder: UUID, @RequestBody command: PreparationCommand) =
    journal.prepare(actors.resolveRequiredTenantAccess(),folder,command.commandId,command.basisHash,command.noEntries,command.reason)

  @PostMapping("/drafts/{id}/dispositions")
  fun discard(@PathVariable folder: UUID,@PathVariable id: UUID,@RequestBody command: DiscardCommand) =
    journal.discard(actors.resolveRequiredTenantAccess(),folder,id,command.commandId,command.importVersion,command.revision,command.reason)
}

data class ConfirmablePreview(val hash: String, val preview: JournalPreviewResponse)
data class PostingCommand(val commandId: UUID, val intent: PostingIntent, val previewHash: String)
data class PreparationCommand(val commandId: UUID, val basisHash: String, val noEntries: Boolean, val reason: String)
data class PreparationResponse(val basis: PreparationBasis, val last: Preparation?,val dispositions: List<DraftDisposition>)
data class DiscardCommand(val commandId: UUID,val importVersion: Int,val revision: Int,val reason: String)
