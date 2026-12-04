package ch.qamwaq.ritomer.exports.domain

import java.time.OffsetDateTime
import java.util.UUID

data class ClosingRevision(val number:Int,val commandId:UUID,val referencePack:UUID,val actorId:UUID,
  val openedAt:OffsetDateTime,val reason:String,val priorArchiveAt:OffsetDateTime?,val priorArchiveActor:UUID?,val packs:List<UUID> = emptyList())
