package ch.qamwaq.ritomer.closing.access
import java.time.LocalDate
import java.util.UUID
data class PeriodIdentity(val id:UUID,val start:LocalDate,val end:LocalDate)
data class ComparisonPeriods(val current:PeriodIdentity,val previous:PeriodIdentity?)
fun interface ClosingPeriodComparisonAccess { fun periods(tenant:UUID,folder:UUID):ComparisonPeriods }
