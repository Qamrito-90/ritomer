package ch.qamwaq.ritomer.closing.infrastructure.persistence

import ch.qamwaq.ritomer.closing.domain.WorkspacePreferences
import ch.qamwaq.ritomer.closing.application.WorkspacePreferencesRepository
import ch.qamwaq.ritomer.closing.infrastructure.local.LocalWorkspacePreferences
import ch.qamwaq.ritomer.closing.domain.ClosingFolder
import ch.qamwaq.ritomer.closing.domain.TreePreference
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue
import java.util.UUID
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@LocalWorkspacePreferences
class JdbcWorkspacePreferencesRepository(private val jdbc:JdbcClient,private val json:ObjectMapper):WorkspacePreferencesRepository {
  private fun query(sql:String,tenant:UUID,actor:UUID,folder:ClosingFolder,view:String)=jdbc.sql(sql)
    .param("t",tenant).param("a",actor).param("f",folder.id).param("s",folder.periodStartOn).param("e",folder.periodEndOn).param("v",view)
  override fun tree(tenant:UUID,actor:UUID,folder:ClosingFolder,view:String)=query("""select revision,branches from workspace_tree_preference
    where tenant_id=:t and actor_id=:a and closing_folder_id=:f and period_start=:s and period_end=:e and view_code=:v""",tenant,actor,folder,view)
    .query { rs,_ -> TreePreference(rs.getInt(1),json.readValue<List<String>>(rs.getString(2))) }.optional().orElse(null)
  override fun saveTree(tenant:UUID,actor:UUID,folder:ClosingFolder,view:String,previous:Int,branches:List<String>):Boolean {
    val sql=if(previous==0)"""insert into workspace_tree_preference(tenant_id,actor_id,closing_folder_id,period_start,period_end,view_code,revision,branches)
      values(:t,:a,:f,:s,:e,:v,1,cast(:b as jsonb)) on conflict do nothing""" else
      """update workspace_tree_preference set branches=cast(:b as jsonb),revision=revision+1 where tenant_id=:t and actor_id=:a and closing_folder_id=:f
        and period_start=:s and period_end=:e and view_code=:v and revision=:previous"""
    var statement=query(sql,tenant,actor,folder,view).param("b",json.writeValueAsString(branches))
    if(previous>0)statement=statement.param("previous",previous)
    return statement.update()==1
  }
  override fun read(tenant:UUID,actor:UUID):WorkspacePreferences? =
    jdbc.sql("select * from workspace_preference where tenant_id=:t and actor_id=:a").param("t",tenant).param("a",actor)
      .query { rs,_ -> WorkspacePreferences(rs.getInt("revision"),rs.getString("density"),rs.getObject("last_folder",UUID::class.java),rs.getString("last_step")) }.optional().orElse(null)
  override fun save(tenant:UUID,actor:UUID,previous:Int,next:WorkspacePreferences):Boolean {
    val sql=if(previous==0) """insert into workspace_preference(tenant_id,actor_id,revision,density,last_folder,last_step)
      values (:t,:a,:n,:density,:f,:s) on conflict(tenant_id,actor_id) do nothing""" else
      """update workspace_preference set revision=:n,density=:density,last_folder=:f,last_step=:s
        where tenant_id=:t and actor_id=:a and revision=:previous"""
    val statement=jdbc.sql(sql).param("t",tenant).param("a",actor).param("n",next.revision)
      .param("density",next.density).param("f",next.lastFolder,java.sql.Types.OTHER).param("s",next.lastStep)
    if(previous!=0)statement.param("previous",previous)
    return statement.update()==1
  }
}
