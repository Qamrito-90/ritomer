package ch.qamwaq.ritomer.workpapers.domain

import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID

data class LibraryVersion(val id:UUID,val number:Int,val name:String,val mediaType:String,val bytes:Long,val hash:String,
  val source:String,val date:LocalDate?,val uploadedAt:OffsetDateTime,val uploadedBy:UUID,val verification:String)
data class LibraryLink(val workpaperId:UUID,val anchorCode:String)
data class LibrarySeries(val id:UUID,val revision:Int,val archived:Boolean,val versions:List<LibraryVersion>,val links:List<LibraryLink>)
data class LibraryResult(val seriesId:UUID,val versionId:UUID,val revision:Int)
data class SavedLibraryCommand(val actor:UUID,val fingerprint:String,val result:LibraryResult)
enum class LibraryEdit { LINK, UNLINK, MOVE, ARCHIVE }
data class LibraryDecision(val commandId:UUID,val expectedRevision:Int,val action:LibraryEdit,val workpaperId:UUID?,val reason:String,val fromWorkpaperId:UUID?=null)
