package ch.qamwaq.ritomer.workpapers.infrastructure.persistence

import ch.qamwaq.ritomer.workpapers.application.*
import ch.qamwaq.ritomer.workpapers.domain.*
import ch.qamwaq.ritomer.workpapers.infrastructure.local.LocalDocumentLibrary
import java.sql.ResultSet
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository

@Repository
@LocalDocumentLibrary
class JdbcDocumentLibraryRepository(private val jdbc:JdbcTemplate):DocumentLibraryRepository {
  private fun ResultSet.uuid(column:String)=getObject(column,UUID::class.java)
  private fun row(rs:ResultSet)=LibraryVersion(rs.uuid("id"),rs.getInt("version_no"),rs.getString("file_name"),rs.getString("media_type"),
    rs.getLong("byte_size"),rs.getString("checksum_sha256"),rs.getString("source_label"),rs.getObject("document_date",LocalDate::class.java),
    rs.getObject("created_at",OffsetDateTime::class.java),rs.uuid("created_by_user_id"),rs.getString("verification_status"))
  private val versions="""select d.*,v.verification_status from document d join document_verification v
    on v.tenant_id=d.tenant_id and v.document_id=d.id where d.tenant_id=? and d.closing_folder_id=?"""
  override fun lockFolder(tenant:UUID,folder:UUID) {
    if(jdbc.query("select id from closing_folder where tenant_id=? and id=? for update",{r,_->r.getObject(1)},tenant,folder).isEmpty())
      throw DocumentNotFoundException("Dossier introuvable.")
  }
  override fun list(tenant:UUID,folder:UUID):List<LibrarySeries> {
    val rows=jdbc.query(versions+" order by d.series_id,d.version_no desc",{r,_->r.uuid("series_id") to row(r)},tenant,folder)
      .groupBy({it.first},{it.second})
    val links=jdbc.query("""select l.series_id,l.workpaper_id,w.anchor_code from document_link l join workpaper w
      on (w.tenant_id,w.closing_folder_id,w.id)=(l.tenant_id,l.closing_folder_id,l.workpaper_id)
      where l.tenant_id=? and l.closing_folder_id=? order by w.anchor_code""",{r,_->r.uuid("series_id") to LibraryLink(r.uuid("workpaper_id"),r.getString("anchor_code"))},tenant,folder)
      .groupBy({it.first},{it.second})
    return jdbc.query("select id,revision,archived from document_series where tenant_id=? and closing_folder_id=? order by id",{r,_->
      val id=r.uuid("id"); LibrarySeries(id,r.getInt("revision"),r.getBoolean("archived"),rows.getValue(id),links[id].orEmpty())
    },tenant,folder)
  }
  override fun binary(tenant:UUID,folder:UUID,version:UUID)=jdbc.query(versions+" and d.id=?",{r,_->
    LibraryBinary(r.getString("storage_backend"),r.getString("storage_object_key"),row(r))
  },tenant,folder,version).singleOrNull()
  override fun command(tenant:UUID,folder:UUID,id:UUID)=jdbc.query("select * from document_library_command where tenant_id=? and closing_folder_id=? and command_id=?",
    {r,_->SavedLibraryCommand(r.uuid("actor_id"),r.getString("fingerprint"),LibraryResult(r.uuid("series_id"),r.uuid("version_id"),r.getInt("revision")))},tenant,folder,id).singleOrNull()
  override fun receipt(tenant:UUID,folder:UUID,id:UUID,actor:UUID,hash:String,result:LibraryResult) {
    jdbc.update("""insert into document_library_command(tenant_id,closing_folder_id,command_id,actor_id,fingerprint,series_id,revision,version_id)
      values(?,?,?,?,?,?,?,?)""",tenant,folder,id,actor,hash,result.seriesId,result.revision,result.versionId)
  }
  override fun createSeries(tenant:UUID,folder:UUID,series:UUID) {jdbc.update("insert into document_series(tenant_id,closing_folder_id,id) values(?,?,?)",tenant,folder,series)}
  override fun version(tenant:UUID,folder:UUID,series:UUID,version:UUID,number:Int,name:String,source:String,date:LocalDate?,actor:UUID,stored:StoredBinaryObject) {
    jdbc.update("""insert into document(id,tenant_id,closing_folder_id,series_id,version_no,file_name,media_type,source_label,document_date,storage_backend,
      storage_object_key,byte_size,checksum_sha256,created_at,created_by_user_id) values(?,?,?,?,?,?,?,?,?,?,?,?,?,current_timestamp,?)""",
      version,tenant,folder,series,number,name,stored.mediaType,source,date,stored.storageBackend.name,stored.storageObjectKey,stored.byteSize,stored.checksumSha256,actor)
    jdbc.update("insert into document_verification(tenant_id,document_id,verification_status) values(?,?,'UNVERIFIED')",tenant,version)
  }
  override fun changeLinks(tenant:UUID,folder:UUID,series:UUID,paper:UUID,add:Boolean) {
    if(add)jdbc.update("insert into document_link(tenant_id,closing_folder_id,series_id,workpaper_id) values(?,?,?,?)",tenant,folder,series,paper)
    else jdbc.update("delete from document_link where tenant_id=? and closing_folder_id=? and series_id=? and workpaper_id=?",tenant,folder,series,paper)
  }
  override fun advance(tenant:UUID,folder:UUID,series:UUID,archived:Boolean) {
    jdbc.update("update document_series set revision=revision+1,archived=? where tenant_id=? and closing_folder_id=? and id=?",archived,tenant,folder,series)
  }
}
