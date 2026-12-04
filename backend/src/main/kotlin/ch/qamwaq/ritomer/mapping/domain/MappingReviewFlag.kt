package ch.qamwaq.ritomer.mapping.domain

import java.time.OffsetDateTime
import java.util.UUID

data class MappingReviewFlag(val commandId:UUID,val accountCode:String,val importVersion:Int,val revision:Int,
  val opened:Boolean,val reason:String,val actorId:UUID,val savedAt:OffsetDateTime)
data class FlagCommand(val commandId:UUID,val accountCode:String,val importVersion:Int,val expectedRevision:Int,val opened:Boolean,val reason:String)
