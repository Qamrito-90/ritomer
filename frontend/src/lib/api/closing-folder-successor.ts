import {z} from "zod";
import {requestJson} from "./http";
import type {ActiveTenant} from "./me";

const id=z.string().uuid();
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fields={name:z.string(),externalRef:z.string().nullable().default(null),start:date,end:date,sourceUpdatedAt:z.string()};
const command=z.object({...fields,commandId:id});
const link=z.object({source:id,target:id,actor:id,createdAt:z.string(),intent:command});
const preview=z.object({...fields,source:id,links:z.array(link)});
const prior=z.object({accountCode:z.string(),targetCode:z.string(),sourceImportVersion:z.number().int().positive(),sourceTaxonomyVersion:z.number().int().positive()});
const proposals=z.object({folder:id,source:id.nullable().default(null),importVersion:z.number().int().positive().nullable().default(null),taxonomyVersion:z.number().int().positive(),
  proposals:z.array(z.object({prior,expectedTarget:z.string().nullable().default(null),selectable:z.boolean(),deprecated:z.boolean()}))});
export type SuccessorPreview=z.infer<typeof preview>;
export type SuccessorCommand=z.infer<typeof command>;
export type PeriodProposals=z.infer<typeof proposals>;
async function request<T>(tenant:ActiveTenant,folder:string,schema:z.ZodType<T,z.ZodTypeDef,unknown>,suffix="",body?:SuccessorCommand) {
  try {
    const response=await requestJson("/api/closing-folders/"+encodeURIComponent(folder)+"/successor"+suffix,{
      method:body?"POST":"GET",headers:{"X-Tenant-Id":tenant.tenantId,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
    if(!response.ok)return null;
    const result=schema.safeParse(await response.json());
    return result.success?result.data:null;
  } catch {return null;}
}
export async function readSuccessor(t:ActiveTenant,f:string) {
  const result=await request(t,f,preview);
  return result?.source===f && result.links.every(l=>l.source!==l.target && (l.source===f || l.target===f))?result:null;
}
export async function createSuccessor(t:ActiveTenant,f:string,body:SuccessorCommand) {
  const result=await request(t,f,link,"",body);
  return result && result.source===f && result.target!==f && result.intent.commandId===body.commandId &&
    result.intent.start===body.start && result.intent.end===body.end && result.intent.name===body.name &&
    result.intent.externalRef===body.externalRef?result:null;
}
export async function readPeriodProposals(t:ActiveTenant,f:string) {
  const result=await request(t,f,proposals,"/mapping-proposals");
  return result?.folder===f && result.source!==f?result:null;
}
