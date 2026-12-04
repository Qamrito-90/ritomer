package ch.qamwaq.ritomer.exports.domain

import java.time.OffsetDateTime
import java.util.UUID

data class ReviewConclusion(val commandId:UUID,val actorId:UUID,val savedAt:OffsetDateTime,val basisHash:String,val objects:Map<String,String>)
data class ClosingReviewState(val basisHash:String,val blockers:List<String>,val history:List<ReviewConclusion>,
  val current:Boolean,val changedObjects:List<String>,
  val historical:List<HistoricalCorrection> = emptyList(),val reviewedTargets:List<ReviewedTarget> = emptyList(),
  val resolutions:List<CorrectionResolution> = emptyList())

data class HistoricalCorrection(val requestId:String,val paper:UUID,val anchor:String,val resolved:Boolean)
data class ReviewedTarget(val paper:UUID,val anchor:String,val basis:String)
data class ResolveCorrection(val commandId:UUID,val requestId:String,val targetPaper:UUID,val basisHash:String,val reason:String)
data class CorrectionResolution(val command:ResolveCorrection,val sourcePaper:UUID,val targetBasis:String,val actor:UUID,val at:OffsetDateTime)
