package ch.qamwaq.ritomer.workpapers.application

import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.shared.application.*
import ch.qamwaq.ritomer.workpapers.domain.*
import ch.qamwaq.ritomer.workpapers.infrastructure.local.LocalDocumentLibrary
import com.fasterxml.jackson.databind.ObjectMapper
import java.security.MessageDigest
import java.time.LocalDate
import java.util.HexFormat
import java.util.UUID
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.*
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.multipart.MultipartFile

@Service
@LocalDocumentLibrary
class DocumentLibraryService(private val repository:DocumentLibraryRepository,private val documents:DocumentService,
  private val folders:ClosingFolderAccess,private val workpapers:WorkpaperRepository,private val storage:BinaryObjectStore,
  private val tx:TransactionTemplate,private val json:ObjectMapper,private val audit:AuditTrail,private val correlation:AuditCorrelationContextProvider) {
  private val maker=setOf("MANAGER","ACCOUNTANT","ADMIN")

  @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
  fun list(actor:TenantAccessContext,folder:UUID):List<LibrarySeries> {
    if(actor.effectiveRoles.none { it in maker || it=="REVIEWER" })throw AccessDeniedException("Lecture refusée.")
    folders.getRequired(actor.tenantId,folder)
    return repository.list(actor.tenantId,folder)
  }
  fun upload(actor:TenantAccessContext,folder:UUID,cmd:UUID,file:MultipartFile,source:String,date:LocalDate?,destination:UUID?,
    seriesId:UUID?,expected:Int,allowDuplicate:Boolean,reason:String):LibraryResult {
    access(actor,folder,false)
    val label=source.trim()
    if(label.length !in 1..250 || reason.length>500 || (seriesId!=null && (reason.isBlank() || destination!=null)) ||
      (seriesId==null && expected!=0))throw DocumentBadRequestException("Vérifiez la source, la version et le motif.")
    val name=documents.normalizeFileName(file.originalFilename)
    val media=documents.normalizeAllowedMediaType(file.contentType)
    documents.validateFileSize(file.size)
    val digest=MessageDigest.getInstance("SHA-256")
    file.inputStream.use { input->java.security.DigestInputStream(input,digest).use { it.transferTo(java.io.OutputStream.nullOutputStream()) } }
    val checksum=HexFormat.of().formatHex(digest.digest())
    val fingerprint=hash(listOf("UPLOAD",name,media,label,date?.toString(),destination,seriesId,expected,allowDuplicate,reason.trim(),checksum))
    val version=UUID.randomUUID()
    val series=seriesId?:version
    var key:String?=null
    try {
      return checkNotNull(tx.execute {
        access(actor,folder,true)
        replay(actor,folder,cmd,fingerprint)?.let { return@execute it }
        val current=repository.list(actor.tenantId,folder)
        val item=seriesId?.let { id -> current.find { it.id==id } ?: throw DocumentNotFoundException("Original introuvable.") }
        if(item!=null && (item.archived || item.revision!=expected)) conflict()
        if(!allowDuplicate && current.any { s->s.versions.any { it.hash==checksum } })throw DocumentConflictException("Ce contenu existe déjà dans ce dossier.")
        if(destination!=null) checkDestination(actor,folder,destination)
        if(item==null)repository.createSeries(actor.tenantId,folder,series) else repository.advance(actor.tenantId,folder,series,false)
        val objectKey="tenants/"+actor.tenantId+"/closing-folders/"+folder+"/originals/"+series+"/versions/"+version
        key=objectKey
        val stored=file.inputStream.use { storage.store(StoreBinaryObjectCommand(objectKey,media,it)) }
        key=stored.storageObjectKey
        check(stored.checksumSha256==checksum && stored.byteSize==file.size)
        repository.version(actor.tenantId,folder,series,version,(item?.versions?.firstOrNull()?.number?:0)+1,name,label,date,actor.actorUserId,stored)
        if(destination!=null)repository.changeLinks(actor.tenantId,folder,series,destination,true)
        record(actor,folder,cmd,if(item==null)"document.library.uploaded" else "document.library.replaced",
          fingerprint,LibraryResult(series,version,expected+1),reason.trim(),destination)
      })
    } catch(failure:Exception) {
      key?.let { objectKey->runCatching { storage.deleteIfExists(objectKey) }.onFailure(failure::addSuppressed) }
      throw failure
    }
  }

  @Transactional
  fun decide(actor:TenantAccessContext,folder:UUID,series:UUID,cmd:LibraryDecision):LibraryResult {
    access(actor,folder,true)
    if(cmd.reason.isBlank() || cmd.reason.length>500 || (cmd.action==LibraryEdit.ARCHIVE)!=(cmd.workpaperId==null) ||
      (cmd.action==LibraryEdit.MOVE)!=(cmd.fromWorkpaperId!=null) || (cmd.fromWorkpaperId!=null && cmd.fromWorkpaperId==cmd.workpaperId))
      throw DocumentBadRequestException("Précisez le changement et son motif.")
    val fingerprint=hash(listOf(series,cmd.action,cmd.expectedRevision,cmd.workpaperId,cmd.fromWorkpaperId,cmd.reason.trim()))
    replay(actor,folder,cmd.commandId,fingerprint)?.let { return it }
    val item=repository.list(actor.tenantId,folder).find { it.id==series }?:throw DocumentNotFoundException("Original introuvable.")
    if(item.archived || item.revision!=cmd.expectedRevision) conflict()
    cmd.workpaperId?.let { paper->
      val linked=item.links.any { it.workpaperId==paper }
      val add=cmd.action!=LibraryEdit.UNLINK
      if(add==linked) conflict()
      if(add)checkDestination(actor,folder,paper)
      cmd.fromWorkpaperId?.let { previous ->
        if(item.links.none { it.workpaperId==previous })conflict()
        repository.changeLinks(actor.tenantId,folder,series,previous,false)
      }
      repository.changeLinks(actor.tenantId,folder,series,paper,add)
    }
    repository.advance(actor.tenantId,folder,series,cmd.action==LibraryEdit.ARCHIVE)
    return record(actor,folder,cmd.commandId,if(cmd.action==LibraryEdit.ARCHIVE)"document.library.archived" else "document.library.linked",
      fingerprint,LibraryResult(series,item.versions.first().id,item.revision+1),cmd.reason.trim(),cmd.workpaperId,cmd.fromWorkpaperId,cmd.action)
  }
  private fun checkDestination(actor:TenantAccessContext,folder:UUID,paper:UUID) {
    val wp=workpapers.findById(actor.tenantId,paper)?.takeIf { it.closingFolderId==folder }?:throw DocumentNotFoundException("Justification introuvable.")
    documents.requireUploadAnchor(actor,folder,wp.anchorCode)
  }
  private fun access(actor:TenantAccessContext,folder:UUID,lock:Boolean) {
    if(actor.effectiveRoles.none { it in maker })throw AccessDeniedException("Modification de pièce refusée.")
    val found=if(lock)folders.lockRequired(actor.tenantId,folder) else folders.getRequired(actor.tenantId,folder)
    if(found.status==ClosingFolderAccessStatus.ARCHIVED)throw DocumentConflictException("Dossier archivé.")
  }
  private fun hash(values:List<Any?>)=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(values)))
  private fun replay(a:TenantAccessContext,f:UUID,id:UUID,hash:String)=repository.command(a.tenantId,f,id)?.let {
    if(it.actor!=a.actorUserId || it.fingerprint!=hash)conflict()
    it.result
  }
  private fun record(a:TenantAccessContext,f:UUID,id:UUID,action:String,hash:String,result:LibraryResult,reason:String,paper:UUID?,previous:UUID?=null,operation:LibraryEdit?=null):LibraryResult {
    repository.receipt(a.tenantId,f,id,a.actorUserId,hash,result)
    audit.append(AppendAuditEventCommand(a.tenantId,a.actorUserId,a.actorSubject,a.effectiveRoles,correlation.currentCorrelationContext(),action,"DOCUMENT_SERIES",
      result.seriesId.toString(),mapOf("closingFolderId" to f.toString(),"versionId" to result.versionId.toString(),"revision" to result.revision,
        "operation" to operation?.name,"reason" to reason,"workpaperId" to paper?.toString(),"fromWorkpaperId" to previous?.toString())))
    return result
  }
  private fun conflict():Nothing=throw DocumentConflictException("La pièce ou ses rattachements ont changé.")
}
