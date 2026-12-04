package ch.qamwaq.ritomer.financials.domain

import java.math.BigDecimal
import java.time.LocalDate
import java.util.UUID
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test

class AdjustmentJournalTest {
  private val start = LocalDate.parse("2026-07-01")
  private val end = start.plusYears(1).minusDays(1)
  private val basis = AdjustmentBasis(2, 4)
  private val balances = mapOf("1000" to BigDecimal("10.05"), "2000" to BigDecimal.ZERO)
  private val draft = AdjustmentDraft(start, "Régularisation", listOf(
    AdjustmentLine("1000", BigDecimal("0.10"), BigDecimal.ZERO),
    AdjustmentLine("1000", BigDecimal("0.20"), BigDecimal.ZERO),
    AdjustmentLine("2000", BigDecimal.ZERO, BigDecimal("0.30"))
  ))

  private fun preview(d: AdjustmentDraft) = AdjustmentJournal.preview(d, start, end, basis, balances)

  @Test
  fun `calculates exact movements per account including both period boundaries`() {
    for (date in listOf(start, end)) {
      val result = preview(draft.copy(date = date))
      assertThat(result.impacts.map { it.accountCode }).containsExactly("1000", "2000")
      assertThat(result.impacts.first().projected).isEqualByComparingTo("10.35")
      assertThat(result.impacts.last().projected).isEqualByComparingTo("-0.30")
      AdjustmentJournal.requireCurrent(result, basis)
    }
  }

  @Test
  fun `rejects invalid drafts and an obsolete preview`() {
    val invalid = listOf(draft.copy(date = start.minusDays(1)), draft.copy(date = end.plusDays(1)),
      draft.copy(description = " "), draft.copy(lines = draft.lines.drop(1)),
      draft.copy(lines = draft.lines.map { it.copy(accountCode = "absent") }))
    invalid.forEach { assertThatThrownBy { preview(it) }.isInstanceOf(IllegalArgumentException::class.java) }
    for (old in listOf(basis.copy(importVersion = 3), basis.copy(journalRevision = 5))) {
      assertThatThrownBy { AdjustmentJournal.requireCurrent(preview(draft), old) }.isInstanceOf(IllegalArgumentException::class.java)
    }
    assertThatThrownBy { AdjustmentLine("1000", BigDecimal.ONE, BigDecimal.ONE) }.isInstanceOf(IllegalArgumentException::class.java)
  }

  @Test
  fun `reversal links original and neutralizes each movement`() {
    val id = UUID.randomUUID()
    val original = preview(draft)
    val reversal = AdjustmentJournal.reverse(id, draft, end, " Montant erroné ")
    assertThat(reversal.originalId).isEqualTo(id)
    assertThat(reversal.reason).isEqualTo("Montant erroné")
    val adjusted = original.impacts.associate { it.accountCode to it.projected }
    val reversed = AdjustmentJournal.preview(reversal.draft, start, end, basis.copy(journalRevision = 5), adjusted)
    reversed.impacts.forEach { assertThat(it.projected).isEqualByComparingTo(balances.getValue(it.accountCode)) }
    assertThat(draft.lines.first().debit).isEqualByComparingTo("0.10")
    assertThatThrownBy { AdjustmentJournal.reverse(id, draft, end, " ") }.isInstanceOf(IllegalArgumentException::class.java)
  }
}
