import {z} from "zod";
import {requestJson} from "./http";
import type {ActiveTenant} from "./me";

const summary=z.object({folder:z.object({id:z.string().uuid(),name:z.string(),externalRef:z.string().nullish(),start:z.string(),end:z.string(),status:z.enum(["DRAFT","ARCHIVED"])}),
  blockerCount:z.number().int().nonnegative(),nextAction:z.enum(["IMPORT_BALANCE","COMPLETE_MANUAL_MAPPING"]).nullish(),latestActivityAt:z.string().nullish()});
export type PortfolioSummary=z.infer<typeof summary>;
export async function readPortfolio(tenant:ActiveTenant,ids:string[]) {
  try {
    const res=await requestJson("/api/closing-portfolio?"+new URLSearchParams({ids:ids.join(",")}),{headers:{"X-Tenant-Id":tenant.tenantId}});
    if(!res.ok)return null;
    const result=z.array(summary).safeParse(await res.json());
    return result.success && result.data.length===ids.length && result.data.every((s,i)=>s.folder.id===ids[i])?result.data:null;
  } catch{return null;}
}
