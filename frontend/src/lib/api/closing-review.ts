import {z} from "zod";
import {requestJson} from "./http";
import type {ActiveTenant} from "./me";

const uuid=z.string().uuid(), hash=z.string().regex(/^[a-f0-9]{64}$/);
const conclusion=z.object({commandId:uuid,actorId:uuid,savedAt:z.string(),basisHash:hash,objects:z.record(hash)});
const resolutionCommand=z.object({commandId:uuid,requestId:z.string(),targetPaper:uuid,basisHash:hash,reason:z.string()});
const resolution=z.object({command:resolutionCommand,sourcePaper:uuid,targetBasis:hash,actor:uuid,at:z.string()});
const review=z.object({basisHash:hash,blockers:z.array(z.string()),history:z.array(conclusion),current:z.boolean(),changedObjects:z.array(z.string()),historical:z.array(z.object({requestId:z.string(),paper:uuid,anchor:z.string(),resolved:z.boolean()})).default([]),
  reviewedTargets:z.array(z.object({paper:uuid,anchor:z.string(),basis:hash})).default([]),resolutions:z.array(resolution).default([])});
const revision=z.object({number:z.number().int().positive(),commandId:uuid,referencePack:uuid,actorId:uuid,openedAt:z.string(),reason:z.string(),
  priorArchiveAt:z.string().nullable().default(null),priorArchiveActor:uuid.nullable().default(null),packs:z.array(uuid)});
export type ClosingReview=z.infer<typeof review>;
export type ClosingRevision=z.infer<typeof revision>;
export type WorkspaceResult<T> = {ok:true;value:T}|{ok:false;status:number};

async function call<T>(tenant:ActiveTenant,folder:string,route:"review"|"revisions"|"review/corrections",schema:z.ZodType<T,z.ZodTypeDef,unknown>,body?:object):Promise<WorkspaceResult<T>> {
  try {
    const response=await requestJson("/api/closing-folders/"+encodeURIComponent(folder)+"/"+route,{
      method:body?"POST":"GET",headers:{"X-Tenant-Id":tenant.tenantId,...(body?{"Content-Type":"application/json"}:{})},
      ...(body?{body:JSON.stringify(body)}:{})
    });
    if(!response.ok)return {ok:false,status:response.status};
    const result=schema.safeParse(await response.json());
    return result.success?{ok:true,value:result.data}:{ok:false,status:502};
  } catch {return {ok:false,status:0};}
}
export const readReview=(t:ActiveTenant,f:string)=>call(t,f,"review",review);
export const concludeReview=(t:ActiveTenant,f:string,commandId:string,basisHash:string)=>call(t,f,"review",conclusion,{commandId,basisHash});
export const readRevisions=(t:ActiveTenant,f:string)=>call(t,f,"revisions",z.array(revision));
export const openRevision=(t:ActiveTenant,f:string,commandId:string,referencePack:string,expectedRevision:number,reason:string)=>
  call(t,f,"revisions",revision,{commandId,referencePack,expectedRevision,reason});

export const resolveCorrection=(t:ActiveTenant,f:string,command:z.infer<typeof resolutionCommand>)=>call(t,f,"review/corrections",resolution,command);
