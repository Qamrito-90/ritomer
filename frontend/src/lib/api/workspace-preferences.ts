import {z} from "zod";
import {requestJson} from "./http";
import type {ActiveTenant} from "./me";
const preferences=z.object({revision:z.number().int().nonnegative(),density:z.enum(["compact","comfort"]),
  lastFolder:z.string().uuid().nullable().default(null),lastStep:z.enum(["overview","import","mapping","journal","evidence","previews","controls","export"])});
export type WorkspacePreferences=z.infer<typeof preferences>;
export async function readOrSavePreferences(tenant:ActiveTenant,body?:WorkspacePreferences) {
  try {
    const r=await requestJson("/api/me/workspace-preferences",{method:body?"PUT":"GET",
      headers:{"X-Tenant-Id":tenant.tenantId,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
    if(!r.ok)return {status:r.status,value:null};
    const parsed=preferences.safeParse(await r.json());
    return {status:parsed.success?200:502,value:parsed.success?parsed.data:null};
  } catch {return {status:0,value:null};}
}

export async function treePreference(tenant:ActiveTenant,folder:string,view:"balance"|"income",body?:{revision:number;branches:string[]}) {
  try {
    const r=await requestJson("/api/me/workspace-preferences/"+encodeURIComponent(folder)+"/tree?view="+view,{
      method:body?"PUT":"GET",headers:{"X-Tenant-Id":tenant.tenantId,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
    if(!r.ok)return null;
    const result=z.object({revision:z.number().int().nonnegative(),branches:z.array(z.string()).nullish()}).safeParse(await r.json());
    return result.success?result.data:null;
  }catch{return null;}
}
