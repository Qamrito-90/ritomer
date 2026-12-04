package ch.qamwaq.ritomer.financials.domain

import java.math.BigDecimal
import java.time.LocalDate
import java.util.UUID

data class AdjustmentBasis(val importVersion: Int, val journalRevision: Long) {
  init {
    require(importVersion > 0 && journalRevision >= 0)
  }
}

data class AdjustmentLine(val accountCode: String, val debit: BigDecimal, val credit: BigDecimal) {
  init {
    require(accountCode.isNotBlank())
    require(debit.signum() >= 0 && credit.signum() >= 0)
    require((debit.signum() > 0) != (credit.signum() > 0)) { "Une ligne exige un montant au débit ou au crédit." }
  }

  val movement: BigDecimal get() = debit.subtract(credit)
}

data class AdjustmentDraft(
  val date: LocalDate,
  val description: String,
  val lines: List<AdjustmentLine>
)

data class AdjustmentImpact(
  val accountCode: String,
  val current: BigDecimal,
  val movement: BigDecimal,
  val projected: BigDecimal
)

data class AdjustmentPreview(val basis: AdjustmentBasis, val impacts: List<AdjustmentImpact>)

data class AdjustmentReversal(val originalId: UUID, val reason: String, val draft: AdjustmentDraft)

object AdjustmentJournal {
  fun preview(
    draft: AdjustmentDraft,
    periodStart: LocalDate,
    periodEnd: LocalDate,
    basis: AdjustmentBasis,
    adjustedBalances: Map<String, BigDecimal>
  ): AdjustmentPreview {
    require(draft.date in periodStart..periodEnd) { "La date doit appartenir à l'exercice." }
    require(draft.description.isNotBlank()) { "Le libellé est obligatoire." }
    require(draft.lines.size >= 2) { "Une écriture exige au moins deux lignes." }
    require(draft.lines.sumOf { it.movement }.signum() == 0) { "L'écriture doit être équilibrée." }
    val impacts = draft.lines.groupBy { it.accountCode }.map { (code, lines) ->
      val current = requireNotNull(adjustedBalances[code]) { "Compte absent de la balance active." }
      val movement = lines.sumOf { it.movement }
      AdjustmentImpact(code, current, movement, current.add(movement))
    }
    return AdjustmentPreview(basis, impacts)
  }

  fun requireCurrent(preview: AdjustmentPreview, current: AdjustmentBasis) {
    require(preview.basis == current) { "La base de l'aperçu a changé." }
  }

  fun reverse(originalId: UUID, original: AdjustmentDraft, correctionDate: LocalDate, reason: String): AdjustmentReversal {
    require(reason.isNotBlank()) { "Un motif est obligatoire pour une contrepassation." }
    return AdjustmentReversal(originalId, reason.trim(), AdjustmentDraft(
      correctionDate, "Contrepassation · " + original.description,
      original.lines.map { AdjustmentLine(it.accountCode, it.credit, it.debit) }
    ))
  }
}
