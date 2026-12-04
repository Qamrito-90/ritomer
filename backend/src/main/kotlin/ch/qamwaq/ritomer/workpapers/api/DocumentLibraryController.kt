package ch.qamwaq.ritomer.workpapers.api

import ch.qamwaq.ritomer.identity.access.TenantAccessResolver
import ch.qamwaq.ritomer.shared.application.WorkspaceCapabilityContributor
import ch.qamwaq.ritomer.workpapers.application.DocumentLibraryService
import ch.qamwaq.ritomer.workpapers.domain.LibraryDecision
import ch.qamwaq.ritomer.workpapers.infrastructure.local.LocalDocumentLibrary
import java.time.LocalDate
import java.util.UUID
import org.springframework.http.MediaType
import org.springframework.web.bind.annotation.*
import org.springframework.web.multipart.MultipartFile

@RestController
@LocalDocumentLibrary
@RequestMapping("/api/closing-folders/{folder}/document-library")
class DocumentLibraryController(private val service:DocumentLibraryService,private val actors:TenantAccessResolver):WorkspaceCapabilityContributor {
  override val workspaceCapability="DOCUMENT_LIBRARY"
  @GetMapping fun list(@PathVariable folder:UUID)=service.list(actors.resolveRequiredTenantAccess(),folder)
  @PostMapping(consumes=[MediaType.MULTIPART_FORM_DATA_VALUE])
  fun upload(@PathVariable folder:UUID,@RequestParam commandId:UUID,@RequestPart file:MultipartFile,@RequestParam source:String,
    @RequestParam(required=false) date:LocalDate?,@RequestParam(required=false) destination:UUID?,@RequestParam(required=false) seriesId:UUID?,
    @RequestParam(defaultValue="0") expectedRevision:Int,@RequestParam(defaultValue="false") allowDuplicate:Boolean,@RequestParam(defaultValue="") reason:String)=
    service.upload(actors.resolveRequiredTenantAccess(),folder,commandId,file,source,date,destination,seriesId,expectedRevision,allowDuplicate,reason)
  @PostMapping("/{series}/decisions")
  fun decide(@PathVariable folder:UUID,@PathVariable series:UUID,@RequestBody decision:LibraryDecision)=service.decide(actors.resolveRequiredTenantAccess(),folder,series,decision)
}
