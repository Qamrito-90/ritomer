package ch.qamwaq.ritomer.financials.domain

import ch.qamwaq.ritomer.financials.access.StatementBasis
import ch.qamwaq.ritomer.financials.access.ComparedAmount
import ch.qamwaq.ritomer.financials.access.StatementComparison
import java.math.BigDecimal

internal fun compareStatementAmounts(current:StatementBasis,prior:StatementBasis?,imported:Map<String,BigDecimal>,adjusted:Map<String,BigDecimal>,
  older:Map<String,BigDecimal>):StatementComparison {
  val reason=when {
    prior==null -> "Aucun exercice précédent lié"
    current.period.start!=prior.period.end.plusDays(1) || current.period.start!=prior.period.start.plusYears(1) ||
      current.period.end.plusDays(1)!=current.period.start.plusYears(1) -> "Périodes non comparables"
    current.currency==null || prior.currency==null -> "Devise de balance non renseignée"
    current.currency!=prior.currency -> "Devises différentes"
    current.taxonomyVersion!=prior.taxonomyVersion -> "Référentiels différents"
    adjusted.isEmpty() || older.isEmpty() -> "États non disponibles sur les deux exercices"
    else -> null
  }
  val amounts=adjusted.mapValues { (code,n) ->
    val base=imported.getValue(code)
    ComparedAmount(base.toPlainString(),n.subtract(base).toPlainString(),older[code]?.takeIf { reason==null }?.toPlainString())
  }
  return StatementComparison(current,prior,reason,amounts)
}
