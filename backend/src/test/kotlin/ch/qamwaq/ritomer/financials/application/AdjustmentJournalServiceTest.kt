package ch.qamwaq.ritomer.financials.application

import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.mapping.access.*
import ch.qamwaq.ritomer.shared.application.*
import java.math.BigDecimal
import java.time.LocalDate
import java.util.UUID
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import org.springframework.security.access.AccessDeniedException
import org.springframework.web.server.ResponseStatusException

class AdjustmentJournalServiceTest {
  private val tenant = UUID.randomUUID()
  private val folder = UUID.randomUUID()
  private val actor = TenantAccessContext(UUID.randomUUID(), "journal-fixture",tenant,setOf("ACCOUNTANT"))
  private val end = LocalDate.of(2026,12,31)
  private val saved = mutableListOf<SavedAdjustment>()
  private val events = mutableListOf<AppendAuditEventCommand>()
  private val postings = mutableListOf<Posting>()
  private val declarations = mutableListOf<Preparation>()
  private val discarded = mutableListOf<DraftDisposition>()
  private var archived = false
  private var version = 1
  private val folders = object : ClosingFolderAccess {
    override fun getRequired(tenantId:UUID,closingFolderId:UUID): ClosingFolderAccessView {
      require(tenantId==tenant && closingFolderId==folder)
      return ClosingFolderAccessView(folder,tenant,if(archived) ClosingFolderAccessStatus.ARCHIVED else ClosingFolderAccessStatus.DRAFT,end.withDayOfYear(1),end)
    }
    override fun lockRequired(tenantId:UUID,closingFolderId:UUID) = getRequired(tenantId,closingFolderId)
  }
  private val repository = object : AdjustmentJournalRepository {
    override fun latest(tenant:UUID,folder:UUID) = saved.groupBy { it.draftId }.values.map { it.last() }
    override fun byCommand(tenant:UUID,folder:UUID,command:UUID) = saved.find { it.commandId==command }
    override fun append(tenant:UUID,folder:UUID,saved:SavedAdjustment) { this@AdjustmentJournalServiceTest.saved += saved }
    override fun postings(tenant:UUID, folder:UUID) = postings.toList()
    override fun appendPosting(tenant:UUID, folder:UUID, posting:Posting) { postings += posting }
    override fun preparations(tenant:UUID, folder:UUID) = declarations.toList()
    override fun appendPreparation(tenant:UUID, folder:UUID, preparation:Preparation) { declarations += preparation }
    override fun dispositions(tenant:UUID,folder:UUID) = discarded.toList()
    override fun appendDisposition(tenant:UUID,folder:UUID,disposition:DraftDisposition) { discarded += disposition }
  }
  private val service = AdjustmentJournalService(folders, ManualMappingAccess { _,f ->
    CurrentManualMappingProjection(f,version,listOf("1000","2000").mapIndexed { i,code ->
      ProjectedManualMappingLine(i+1,code,code,BigDecimal.TEN,BigDecimal.ZERO)
    }, emptyList(),ProjectedManualMappingSummary(2,0,2))
  },repository,object: AuditTrail {
    override fun append(command:AppendAuditEventCommand):UUID { events += command;return UUID.randomUUID() }
  }, AuditCorrelationContextProvider { AuditCorrelationContext("journal-test") })

  @Test
  fun `a replacement stays linked to its reversal across a discarded and reopened draft`() {
    val lines=listOf(JournalLine("1000",BigDecimal.ONE,BigDecimal.ZERO),JournalLine("2000",BigDecimal.ZERO,BigDecimal.ONE))
    val edit=DraftEdit(UUID.randomUUID(),0,version,end,"Provision",lines)
    val draft=service.save(actor,folder,UUID.randomUUID(),edit)
    val intent=PostingIntent(draft.draftId,1,date=end)
    fun apply(intent:PostingIntent)=service.post(actor,folder,intent,UUID.randomUUID(),service.previewPosting(actor,folder,intent).hash)
    val original=apply(intent)
    val reversed=apply(intent.copy(originalId=original.id,reason="Montant corrigé"))
    val replacement=service.save(actor,folder,UUID.randomUUID(),edit.copy(commandId=UUID.randomUUID(),replacementFor=reversed.id))
    val withDraft=service.preparationBasis(actor,folder)
    assertThat(withDraft.openDrafts).containsExactly(replacement.draftId)
    assertThatThrownBy { service.prepare(actor,folder,UUID.randomUUID(),withDraft.hash,false,"") }.isInstanceOf(ResponseStatusException::class.java)
    service.discard(actor,folder,replacement.draftId,UUID.randomUUID(),version,1,"À reprendre")
    val discardedBasis=service.preparationBasis(actor,folder)
    assertThat(discardedBasis.openDrafts).isEmpty()
    assertThat(discardedBasis.hash).isNotEqualTo(withDraft.hash)
    val updated=service.save(actor,folder,replacement.draftId,edit.copy(commandId=UUID.randomUUID(),expectedRevision=1,replacementFor=reversed.id,description="Nouvelle provision"))
    assertThat(service.preparationBasis(actor,folder).openDrafts).containsExactly(updated.draftId)
    val posted=apply(intent.copy(draftId=updated.draftId,draftRevision=updated.revision))
    assertThat(posted.intent.draftId).isEqualTo(replacement.draftId)
    assertThat(updated.replacementFor).isEqualTo(reversed.id)
    assertThat(reversed.intent.originalId).isEqualTo(original.id)
    assertThat(postings.map { it.kind.name }).containsExactly("APPLY","REVERSAL","APPLY")
    val ready=service.preparationBasis(actor,folder)
    assertThat(ready.openDrafts).isEmpty()
    val command=UUID.randomUUID()
    val accepted=service.prepare(actor,folder,command,ready.hash,false,"")
    assertThat(service.prepare(actor,folder,command,ready.hash,false,"")).isEqualTo(accepted)
    assertThat(declarations).hasSize(1)
  }

  @Test
  fun `only explicit current previews apply and reverse once and reimports start with imported balances`() {
    val lines = listOf(JournalLine("1000", BigDecimal("1.01"), BigDecimal.ZERO), JournalLine("2000", BigDecimal.ZERO, BigDecimal("1.01")))
    val edit = DraftEdit(UUID.randomUUID(), 0, version, end, "Provisions", lines)
    val empty = service.preparationBasis(actor, folder)
    assertThat(declarations).isEmpty()
    service.prepare(actor,folder,UUID.randomUUID(),empty.hash,true,"")
    val draft = service.save(actor, folder, UUID.randomUUID(), edit)
    val intent = PostingIntent(draft.draftId,1,date=end)
    assertThat(service.preparationBasis(actor, folder).hash).isNotEqualTo(empty.hash)
    val preview = service.previewPosting(actor, folder, intent)
    val cmd = UUID.randomUUID()
    val applied = service.post(actor,folder,intent,cmd,preview.hash)
    assertThat(service.post(actor,folder,intent,cmd,preview.hash)).isEqualTo(applied)
    assertThatThrownBy { service.post(actor,folder,intent,UUID.randomUUID(),preview.hash) }.isInstanceOf(ResponseStatusException::class.java)
    assertThatThrownBy { service.save(actor,folder,draft.draftId,edit.copy(commandId=UUID.randomUUID(),expectedRevision=1)) }.isInstanceOf(ResponseStatusException::class.java)
    val reversal = intent.copy(originalId=applied.id,reason="Montant à corriger")
    val inverse = service.previewPosting(actor,folder,reversal)
    assertThat(inverse.simulation.impacts.first().current).isEqualByComparingTo("11.01")
    assertThat(inverse.simulation.impacts.first().projected).isEqualByComparingTo("10")
    assertThatThrownBy { service.post(actor,folder,reversal,UUID.randomUUID(),preview.hash) }.isInstanceOf(ResponseStatusException::class.java)
    service.post(actor,folder,reversal,UUID.randomUUID(),inverse.hash)
    assertThatThrownBy { service.previewPosting(actor,folder,reversal) }.isInstanceOf(ResponseStatusException::class.java)
    val prepared = service.preparationBasis(actor, folder)
    service.prepare(actor,folder,UUID.randomUUID(),prepared.hash,false,"")
    val replacement = service.save(actor,folder,UUID.randomUUID(),edit.copy(commandId=UUID.randomUUID(),replacementFor=postings.last().id))
    version++
    assertThatThrownBy { service.save(actor,folder,replacement.draftId,edit.copy(commandId=UUID.randomUUID(),importVersion=version,expectedRevision=1,replacementFor=postings.last().id)) }.isInstanceOf(ResponseStatusException::class.java)
    assertThat(saved.count { it.draftId==replacement.draftId }).isEqualTo(1)
    val next = service.save(actor,folder,UUID.randomUUID(),edit.copy(commandId=UUID.randomUUID(),importVersion=version))
    val reset = service.preview(actor,folder,next.draftId,1)
    assertThat(reset.basis.journalRevision).isZero()
    assertThat(reset.impacts.first().current).isEqualByComparingTo("10")
    assertThat(postings).hasSize(2)
    assertThat(events.map { it.action }).containsOnlyOnce("adjustment.applied","adjustment.reversed")
  }

  @Test
  fun `draft history replay and preview require the same intent and active basis`() {
    val id=UUID.randomUUID()
    val lines=listOf(JournalLine("1000",BigDecimal.ONE,BigDecimal.ZERO),JournalLine("2000",BigDecimal.ZERO,BigDecimal("1.00")))
    val cmd=DraftEdit(UUID.randomUUID(),0,version,end,"Régularisation",lines)
    val first=service.save(actor,folder,id,cmd)
    assertThat(service.save(actor,folder,id,cmd.copy(lines=listOf(lines[0].copy(debit=BigDecimal("1.00")),lines[1])))).isEqualTo(first)
    assertThat(service.preview(actor,folder,id,1).impacts.first().projected).isEqualByComparingTo("11.00")
    assertThatThrownBy { service.save(actor,folder,id,cmd.copy(description="autre")) }.isInstanceOf(ResponseStatusException::class.java)
    assertThatThrownBy { service.save(actor,folder,id,cmd.copy(commandId=UUID.randomUUID())) }.isInstanceOf(ResponseStatusException::class.java)
    val incomplete=cmd.copy(commandId=UUID.randomUUID(),expectedRevision=1,lines=lines.take(1))
    assertThat(service.save(actor,folder,id,incomplete).revision).isEqualTo(2)
    assertThatThrownBy { service.preview(actor,folder,id,2) }.isInstanceOf(ResponseStatusException::class.java)
    version++
    assertThatThrownBy { service.preview(actor,folder,id,2) }.isInstanceOf(ResponseStatusException::class.java)
    assertThatThrownBy { service.save(actor.copy(effectiveRoles=setOf("REVIEWER")),folder,id,cmd) }.isInstanceOf(AccessDeniedException::class.java)
    archived=true
    assertThatThrownBy { service.save(actor,folder,id,cmd) }.isInstanceOf(ResponseStatusException::class.java)
    assertThat(events.map {it.action}).containsExactly("adjustment.draft.saved","adjustment.draft.saved")
    assertThat(saved).hasSize(2)
  }
}
