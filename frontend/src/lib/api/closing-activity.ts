import {z} from "zod";
import {requestJson} from "./http";
import type {ActiveTenant} from "./me";
const activity=z.object({id:z.string().uuid(),at:z.string(),actor:z.string().nullish(),action:z.string(),objectType:z.string(),objectId:z.string(),
  accountCode:z.string().nullish(),anchorCode:z.string().nullish(),version:z.string().nullish(),decision:z.string().nullish(),before:z.string().nullish(),after:z.string().nullish()});
export type ClosingActivity=z.infer<typeof activity>;
export async function readActivity(tenant:ActiveTenant,folder:string,cursor?:ClosingActivity,object?:{kind:string;id:string},family?:string) {
  const search=new URLSearchParams({limit:"25"});
  if(family)search.set("family",family);
  if(cursor){search.set("before",cursor.at);search.set("beforeId",cursor.id);}
  if(object){search.set("kind",object.kind);search.set("objectId",object.id);}
  try {
    const res=await requestJson("/api/closing-folders/"+encodeURIComponent(folder)+"/activity?"+search,{headers:{"X-Tenant-Id":tenant.tenantId}});
    if(res.status===401 || res.status===403 || res.status===404)return "denied" as const;
    if(!res.ok)return null;
    const parsed=z.array(activity).max(25).safeParse(await res.json());
    return parsed.success?parsed.data:null;
  } catch{return null;}
}
