import {z} from "zod";
import {requestJson} from "./http";
import type {ActiveTenant} from "./me";
const flag=z.object({commandId:z.string().uuid(),accountCode:z.string(),importVersion:z.number().int().positive(),revision:z.number().int().positive(),
  opened:z.boolean(),reason:z.string(),actorId:z.string().uuid(),savedAt:z.string()});
const listing=z.object({folder:z.string().uuid(),importVersion:z.number().int().positive().nullish(),flags:z.array(flag)});
export type MappingReviewFlag=z.infer<typeof flag>;
export async function readFlags(tenant:ActiveTenant,folder:string) {
  try{
    const res=await requestJson("/api/closing-folders/"+encodeURIComponent(folder)+"/mapping-review-flags",{headers:{"X-Tenant-Id":tenant.tenantId}});
    if(!res.ok)return null;
    const data=listing.safeParse(await res.json());
    return data.success && data.data.folder===folder && data.data.flags.every(f=>f.importVersion===data.data.importVersion)?data.data:null;
  } catch{return null;}
}
export type FlagDecision={commandId:string;accountCode:string;importVersion:number;expectedRevision:number;opened:boolean;reason:string};
export async function saveFlag(tenant:ActiveTenant,folder:string,decision:FlagDecision) {
  try{
    const res=await requestJson("/api/closing-folders/"+encodeURIComponent(folder)+"/mapping-review-flags",{method:"POST",headers:{"X-Tenant-Id":tenant.tenantId,"Content-Type":"application/json"},body:JSON.stringify(decision)});
    if(!res.ok)return false;
    const row=flag.safeParse(await res.json());
    return row.success && row.data.commandId===decision.commandId && row.data.revision===decision.expectedRevision+1 && row.data.accountCode===decision.accountCode &&
      row.data.opened===decision.opened && row.data.reason===decision.reason && row.data.importVersion===decision.importVersion;
  }catch{return false;}
}
