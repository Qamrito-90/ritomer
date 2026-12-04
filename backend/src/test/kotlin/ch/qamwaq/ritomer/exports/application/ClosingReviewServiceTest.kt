package ch.qamwaq.ritomer.exports.application

import ch.qamwaq.ritomer.closing.access.*
import ch.qamwaq.ritomer.controls.access.*
import ch.qamwaq.ritomer.exports.domain.*
import ch.qamwaq.ritomer.financials.access.*
import ch.qamwaq.ritomer.identity.access.TenantAccessContext
import ch.qamwaq.ritomer.shared.application.*
import ch.qamwaq.ritomer.workpapers.access.*
import com.fasterxml.jackson.databind.ObjectMapper
import java.util.UUID
import org.assertj.core.api.Assertions.*
import org.junit.jupiter.api.Test
import org.mockito.Mockito
import org.springframework.security.access.AccessDeniedException
import org.springframework.web.server.ResponseStatusException

class ClosingReviewServiceTest {
  val folder=UUID.randomUUID()
  val tenant=UUID.randomUUID()
  val actor=TenantAccessContext(UUID.randomUUID(),"test-review",tenant,setOf("REVIEWER"))
  var ready=true
  var version=1
  var correction=true
  var anchored=true
  val sourcePaper=UUID.randomUUID();val targetPaper=UUID.randomUUID()
  var primaryDependency: String? = null
  var secondaryDependency: String? = null
  var targetBasis:String?=null
  fun note(id:UUID,status:String)=WorkpaperDetailsReadModel(id.toString(),"Note",status,null,1,1,"Création",actor.actorUserId.toString(),"Modification",actor.actorUserId.toString(),"Revue",actor.actorUserId.toString(),emptyList())
  val history=mutableListOf<ReviewConclusion>()
  val events=mutableListOf<AppendAuditEventCommand>()
  val access=object:ClosingFolderAccess {
    override fun getRequired(tenantId:UUID,closingFolderId:UUID):ClosingFolderAccessView {
      check(tenantId==tenant && closingFolderId==folder)
      return ClosingFolderAccessView(folder,tenant,ClosingFolderAccessStatus.DRAFT)
    }
    override fun lockRequired(tenantId:UUID,closingFolderId:UUID)=getRequired(tenantId,closingFolderId)
  }
  val repository=object:ClosingReviewRepository {
    val resolutions=mutableListOf<CorrectionResolution>()
    override fun resolutions(tenant:UUID,folder:UUID)=resolutions.toList()
    override fun resolve(tenant:UUID,folder:UUID,resolution:CorrectionResolution){resolutions+=resolution}
    override fun history(tenant:UUID,folder:UUID)=history.toList()
    override fun append(tenant:UUID,folder:UUID,entry:ReviewConclusion){history+=entry}
  }
  val revisions=Mockito.mock(ClosingRevisionRepository::class.java)
  val audit=object:AuditTrail {override fun append(command:AppendAuditEventCommand):UUID {events+=command;return UUID.randomUUID()}}
  val correlation=AuditCorrelationContextProvider { AuditCorrelationContext("local-test") }
  val service=ClosingReviewService(access,ControlsReadModelAccess { _,_ ->
    ControlsReadModel(folder.toString(),"DRAFT",if(ready)"READY" else "BLOCKED",true,version,ControlsMappingSummaryReadModel(1,1,0),
      emptyList(),if(ready) emptyList() else listOf(ControlResultReadModel("UNMAPPED","FAIL","ERROR","Compte à affecter")),null)
  }, WorkpapersReadModelAccess { _,_ ->
    val item=WorkpaperItemReadModel("BS.A","Actif","BS","BALANCE","LEAF",anchored,note(sourcePaper,if(correction)"CHANGES_REQUESTED" else "READY_FOR_REVIEW"),emptyList(),null,currentBasis="current-" + version,dependencyBasis=primaryDependency,correctionRequestId=if(correction)"record:42" else null,correctionOpen=correction)
    val other=targetBasis?.let { item.copy(anchorCode="BS.B",isCurrentStructure=true,workpaper=note(targetPaper,"REVIEWED"),decisionOnCurrentBasis=true,currentBasis=it,dependencyBasis=secondaryDependency,correctionOpen=false,correctionRequestId=null) }
    WorkpapersReadModel(folder.toString(),"DRAFT","READY",version,emptyList(),null,WorkpapersSummaryCountsReadModel(1,0,0,0,0,1),
      listOfNotNull(item.takeIf { anchored },other),if(anchored) emptyList() else listOf(item))
  }, FinancialSummaryReadModelAccess { _,_ ->
    FinancialSummaryReadModel(folder.toString(),"DRAFT","READY","READY",version,FinancialSummaryCoverageReadModel(1,1,0,"1"),
      emptyList(),null,UnmappedBalanceImpactReadModel("0","0","0"),null,null,0)
  },repository,ObjectMapper(),audit,correlation,revisions)

  @Test fun openCorrectionBlocksBeforeAndAfterAnchorLeavesCurrentStructure() {
    for(current in listOf(true,false)) {
      anchored=current
      val state=service.read(actor,folder)
      assertThat(state.blockers).contains("Correction demandée · BS.A")
      assertThatThrownBy {service.conclude(actor,folder,UUID.randomUUID(),state.basisHash)}.isInstanceOf(ResponseStatusException::class.java)
    }
    assertThat(events).isEmpty()
  }

  @Test fun humanDecisionRequiresCurrentBasisPermissionsAndResolvedBlockers() {
    correction=false
    ready=false
    val blocked=service.read(actor,folder)
    assertThat(blocked.blockers).contains("Compte à affecter")
    ready=true
    val state=service.read(actor,folder)
    assertThatThrownBy {service.conclude(actor,folder,UUID.randomUUID(),blocked.basisHash)}.isInstanceOf(ResponseStatusException::class.java)
    assertThatThrownBy {service.conclude(actor.copy(effectiveRoles=setOf("ACCOUNTANT")),folder,UUID.randomUUID(),state.basisHash)}.isInstanceOf(AccessDeniedException::class.java)
    val id=UUID.randomUUID()
    val result=service.conclude(actor,folder,id,state.basisHash)
    assertThat(service.conclude(actor,folder,id,state.basisHash)).isEqualTo(result)
    assertThatThrownBy {service.conclude(actor,folder,UUID.randomUUID(),state.basisHash)}.isInstanceOf(ResponseStatusException::class.java)
    assertThat(events).hasSize(1)
    version++
    val changed=service.read(actor,folder)
    assertThat(changed.current).isFalse()
    assertThat(changed.changedObjects).contains("Balance et écritures")
  }

  @Test fun obsoleteCorrectionMustStayLinkedToACurrentReviewedSource() {
    anchored=false;targetBasis="première base"
    val state=service.read(actor,folder)
    val command=ResolveCorrection(UUID.randomUUID(),"record:42",targetPaper,state.basisHash,"Justifiée dans B")
    assertThatThrownBy { service.resolve(actor,folder,command.copy(targetPaper=sourcePaper)) }.isInstanceOf(ResponseStatusException::class.java)
    val saved=service.resolve(actor,folder,command)
    assertThat(service.resolve(actor,folder,command)).isEqualTo(saved)
    assertThat(service.read(actor,folder).blockers).isEmpty()
    targetBasis="montant modifié"
    assertThat(service.read(actor,folder).blockers).contains("Correction demandée · BS.A")
    assertThat(service.read(actor,folder).historical.single().resolved).isFalse()
  }

  @Test fun reimportChangesTheConclusionAndOnlyNamesTheAffectedWorkpaper() {
    correction = false
    targetBasis = "strict-b1"
    primaryDependency = "stable-a"
    secondaryDependency = "stable-b"
    val receipt = service.conclude(actor,folder,UUID.randomUUID(),service.read(actor,folder).basisHash)
    history[0] = receipt.copy(objects = receipt.objects.filterKeys { !it.startsWith("dependency-v2/") })
    assertThat(service.read(actor,folder).current).isTrue()
    history[0] = receipt
    version++
    targetBasis = "strict-b2"
    secondaryDependency = "modified-b"
    val updated = service.read(actor,folder)
    assertThat(updated.current).isFalse()
    assertThat(updated.changedObjects).contains("Balance et écritures","Justification · BS.B").doesNotContain("Justification · BS.A")
    assertThat(updated.changedObjects).noneMatch { it.startsWith("dependency-v2/") }
  }

  @Test fun onlyManagersAndAdminsCanOpenMotivatedRevision() {
    val pack=UUID.randomUUID()
    val packs=Mockito.mock(ExportPackRepository::class.java)
    val archive=Mockito.mock(ClosingFolderRevisionAccess::class.java)
    val rev=ClosingRevisionService(access,archive,revisions,packs,audit,correlation)
    for(role in listOf("REVIEWER","ACCOUNTANT")) {
      assertThatThrownBy {rev.open(actor.copy(effectiveRoles=setOf(role)),folder,UUID.randomUUID(),pack,0,"Motif")}.isInstanceOf(AccessDeniedException::class.java)
    }
    for(role in listOf("MANAGER","ADMIN")) {
      assertThatThrownBy {rev.open(actor.copy(effectiveRoles=setOf(role)),folder,UUID.randomUUID(),pack,0," ")}.isInstanceOf(ResponseStatusException::class.java)
    }
    Mockito.verifyNoInteractions(archive,packs)
  }
}
