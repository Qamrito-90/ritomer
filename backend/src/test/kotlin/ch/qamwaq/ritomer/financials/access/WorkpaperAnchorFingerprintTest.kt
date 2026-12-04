package ch.qamwaq.ritomer.financials.access

import ch.qamwaq.ritomer.mapping.access.StructuredFinancialStatementEntry
import java.math.BigDecimal
import java.util.UUID
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test

class WorkpaperAnchorFingerprintTest {
  private val opening = AdjustmentSnapshot(UUID.randomUUID(), UUID.randomUUID(), 1, 0, emptyList())
  private fun row(code: String, debit: String, credit: String) =
    StructuredFinancialStatementEntry(code, "CASH", "ASSETS", "LIQUID", "Liquidités", 1, false, BigDecimal(debit), BigDecimal(credit))

  @Test
  fun `shows prior and current balances with the statement sign for revenues and assets`() {
    val income = CurrentWorkpaperAnchor("REV", "Revenus", "PL.REVENUE", CurrentWorkpaperStatementKind.INCOME_STATEMENT,
      CurrentWorkpaperBreakdownType.SECTION, adjustedNet = BigDecimal("-100.35"))
    assertThat(income.statementAmount()).isEqualTo("100.35")
    assertThat(income.statementAmount(BigDecimal("-97.30"))).isEqualTo("97.30")
    assertThat(income.copy(summaryBucketCode = "BS.ASSET").statementAmount()).isEqualTo("-100.35")
  }

  @Test
  fun `compares dependencies of one anchor while retaining strict command and currency boundaries`() {
    val a = listOf(row("1000", "105", "5"))
    val b = listOf(row("2000", "7", "3"))
    val next = opening.copy(importVersion = 2)
    fun fingerprint(s: AdjustmentSnapshot, rows: List<StructuredFinancialStatementEntry>, unit: String? = "CHF") =
      s.dependencyFingerprint(2, "LIQUID", "BALANCE_SHEET", unit, rows)
    assertThat(next.anchorFingerprint(2, a)).isNotEqualTo(opening.anchorFingerprint(2, a))
    assertThat(fingerprint(next, a)).isEqualTo(fingerprint(opening, a))
    assertThat(fingerprint(next, b)).isNotEqualTo(fingerprint(next, listOf(row("2000", "8", "4"))))
    assertThat(fingerprint(next, a, "EUR")).isNotEqualTo(fingerprint(opening, a))
    assertThat(fingerprint(next, a, null)).isNull()
    assertThat(fingerprint(next, listOf(a.single().copy(targetCode = "OTHER")))).isNotEqualTo(fingerprint(next, a))
    val movement = PostedMovement(UUID.randomUUID(), "2000", BigDecimal.ONE, BigDecimal.ONE)
    val amended = next.copy(journalRevision = 2, movements = listOf(movement))
    assertThat(fingerprint(amended, a)).isEqualTo(fingerprint(next, a))
    assertThat(fingerprint(amended, b)).isNotEqualTo(fingerprint(next, b))
  }
}
