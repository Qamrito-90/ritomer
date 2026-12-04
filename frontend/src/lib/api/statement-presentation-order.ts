import {z} from "zod";
import {requestJson} from "./http";
import type {ActiveTenant} from "./me";
const order=z.object({parent:z.string(),revision:z.number().int().positive(),taxonomyVersion:z.number().int().positive(),codes:z.array(z.string())});
export async function reorderStatement(tenant:ActiveTenant,folder:string,body:{parent:string;expectedRevision:number;importVersion:number;taxonomyVersion:number;codes:string[]}) {
  try {
    const res=await requestJson("/api/closing-folders/"+encodeURIComponent(folder)+"/presentation-order",{method:"PUT",headers:{"X-Tenant-Id":tenant.tenantId,"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!res.ok)return false;
    const parsed=order.safeParse(await res.json());
    return parsed.success && parsed.data.parent===body.parent && parsed.data.taxonomyVersion===body.taxonomyVersion &&
      parsed.data.revision===body.expectedRevision+1 && JSON.stringify(parsed.data.codes)===JSON.stringify(body.codes);
  }catch{return false;}
}
