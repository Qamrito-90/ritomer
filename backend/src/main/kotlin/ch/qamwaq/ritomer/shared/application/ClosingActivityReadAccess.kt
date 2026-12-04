package ch.qamwaq.ritomer.shared.application

import java.time.OffsetDateTime
import java.util.UUID

data class ClosingActivity(val id:UUID,val at:OffsetDateTime,val actor:String?,val action:String,val objectType:String,val objectId:String,
  val accountCode:String?,val anchorCode:String?,val version:String?,val decision:String?,val before:String?,val after:String?)
enum class ActivityFamily(val prefixes:List<String>) {
  FOLDER(listOf("CLOSING_FOLDER.","closing.successor.")), IMPORT(listOf("BALANCE_IMPORT.")),
  MAPPING(listOf("MANUAL_MAPPING.","mapping.flag.")), JOURNAL(listOf("adjustment.")),
  WORKPAPER(listOf("WORKPAPER.CREATED","WORKPAPER.UPDATED")), DOCUMENT(listOf("DOCUMENT.","document.library.")),
  REVIEW(listOf("WORKPAPER.REVIEW_STATUS_CHANGED","closing.review.","closing.revision.")), EXPORT(listOf("EXPORT_PACK."))
}
interface ClosingActivityReadAccess {
  fun list(tenant:UUID,folder:UUID,before:OffsetDateTime?,beforeId:UUID?,objectType:String?,objectId:String?,limit:Int,family:ActivityFamily?=null):List<ClosingActivity>
}
