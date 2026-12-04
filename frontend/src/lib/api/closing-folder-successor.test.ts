import {afterEach,describe,expect,it,vi} from "vitest";
import {readSuccessor,readPeriodProposals,createSuccessor} from "./closing-folder-successor";
import {openRevision,readRevisions} from "./closing-review";
import {postingHistory,preparationBasis} from "./adjustment-journal";
import {readOrSavePreferences} from "./workspace-preferences";
import {requestJson} from "./http";

vi.mock("./http",()=>({requestJson:vi.fn()}));
const f="aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",n="bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const tenant={tenantId:n,tenantSlug:"alpha",tenantName:"Alpha"};
const stamp="2026-01-01T00:00:00Z";
const body={commandId:n,name:"N+1",sourceUpdatedAt:stamp,start:"2027-01-01",end:"2027-12-31",externalRef:null};
function respond(value:unknown){vi.mocked(requestJson).mockResolvedValueOnce(new Response(JSON.stringify(value),{status:200}));}
afterEach(()=>vi.clearAllMocks());
describe("réponses JSON du serveur local, champs nuls omis",()=>{
  it("relit le dossier précédent et contrôle l’identité du nouveau",async()=>{
    const fields={sourceUpdatedAt:stamp,name:"N+1",start:body.start,end:body.end};
    respond({...fields,source:f,links:[]});expect((await readSuccessor(tenant,f))?.externalRef).toBeNull();
    respond({...fields,source:n,links:[]});expect(await readSuccessor(tenant,f)).toBeNull();
    respond({source:f,target:n,actor:n,createdAt:stamp,intent:{...fields,commandId:n}});
    expect((await createSuccessor(tenant,f,body))?.target).toBe(n);
    respond({source:f,target:f,actor:n,createdAt:stamp,intent:body});expect(await createSuccessor(tenant,f,body)).toBeNull();
    respond({folder:f,taxonomyVersion:3,proposals:[]});expect(await readPeriodProposals(tenant,f)).toMatchObject({source:null,importVersion:null});
  });
  it("lit une nouvelle révision sur dossier déjà remis avec ou sans archive antérieure",async()=>{
    const item={number:1,commandId:n,referencePack:f,actorId:n,openedAt:stamp,reason:"Pièce reçue",packs:[]};
    respond(item);expect(await openRevision(tenant,f,n,f,0,item.reason)).toMatchObject({ok:true,value:{priorArchiveAt:null}});
    respond([item,{...item,number:2,priorArchiveAt:stamp,priorArchiveActor:f}]);
    expect(await readRevisions(tenant,f)).toMatchObject({ok:true,value:[{priorArchiveActor:null},{priorArchiveActor:f}]});
  });
  it("lit une application sans contrepassation et un journal sans déclaration",async()=>{
    const hash="b".repeat(64);
    respond([{id:f,commandId:n,previewHash:hash,importVersion:1,journalRevision:1,authorId:n,savedAt:stamp,kind:"APPLY",
      intent:{draftId:n,draftRevision:1,date:"2026-12-31",reason:""},lines:[]}]);
    expect(await postingHistory(tenant,f)).toMatchObject({ok:true,value:[{intent:{originalId:null}}]});
    respond({basis:{importVersion:1,hash,openDrafts:[]},dispositions:[]});
    expect(await preparationBasis(tenant,f)).toMatchObject({ok:true,value:{last:null}});
    respond({revision:0,density:"compact",lastStep:"overview"});
    expect(await readOrSavePreferences(tenant)).toMatchObject({status:200,value:{lastFolder:null}});
  });
});
