package ch.qamwaq.ritomer.closing.application
import ch.qamwaq.ritomer.closing.domain.WorkspacePreferences
import java.util.UUID

interface WorkspacePreferencesRepository {
  fun tree(tenant:UUID,actor:UUID,folder:ch.qamwaq.ritomer.closing.domain.ClosingFolder,view:String):ch.qamwaq.ritomer.closing.domain.TreePreference?
  fun saveTree(tenant:UUID,actor:UUID,folder:ch.qamwaq.ritomer.closing.domain.ClosingFolder,view:String,previous:Int,branches:List<String>):Boolean
  fun read(tenant:UUID,actor:UUID):WorkspacePreferences?
  fun save(tenant:UUID,actor:UUID,previous:Int,next:WorkspacePreferences):Boolean
}
