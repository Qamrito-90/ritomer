package ch.qamwaq.ritomer.workpapers.application

import ch.qamwaq.ritomer.workpapers.domain.*
import java.time.LocalDate
import java.util.UUID

data class LibraryBinary(val backend:String,val storageKey:String,val version:LibraryVersion)
interface DocumentLibraryRepository {
  fun lockFolder(tenant:UUID,folder:UUID)
  fun list(tenant:UUID,folder:UUID):List<LibrarySeries>
  fun binary(tenant:UUID,folder:UUID,version:UUID):LibraryBinary?
  fun command(tenant:UUID,folder:UUID,id:UUID):SavedLibraryCommand?
  fun receipt(tenant:UUID,folder:UUID,id:UUID,actor:UUID,hash:String,result:LibraryResult)
  fun createSeries(tenant:UUID,folder:UUID,series:UUID)
  fun version(tenant:UUID,folder:UUID,series:UUID,version:UUID,number:Int,name:String,source:String,date:LocalDate?,actor:UUID,stored:StoredBinaryObject)
  fun changeLinks(tenant:UUID,folder:UUID,series:UUID,paper:UUID,add:Boolean)
  fun advance(tenant:UUID,folder:UUID,series:UUID,archived:Boolean)
}
