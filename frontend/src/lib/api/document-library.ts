import {z} from "zod";
import {requestJson} from "./http";
import type {ActiveTenant} from "./me";
const id=z.string().uuid(),integer=z.number().int().positive(),hash=z.string().regex(/^[a-f0-9]{64}$/);
const version=z.object({id,number:integer,name:z.string(),mediaType:z.string(),bytes:integer,hash,source:z.string(),date:z.string().nullish(),
  uploadedAt:z.string(),uploadedBy:id,verification:z.enum(["UNVERIFIED","VERIFIED","REJECTED"])});
const series=z.object({id,revision:integer,archived:z.boolean(),versions:z.array(version).nonempty(),links:z.array(z.object({workpaperId:id,anchorCode:z.string()}))});
export type LibrarySeries=z.infer<typeof series>;
const receipt=z.object({seriesId:id,versionId:id,revision:integer});
export async function getLibrary(t:ActiveTenant,folder:string) {
  try {const res=await requestJson(route(folder),{headers:{"X-Tenant-Id":t.tenantId}});
    if(!res.ok)return {status:res.status,rows:null};
    const r=z.array(series).safeParse(await res.json());
    return r.success && r.data.every(s=>s.versions.every((v,i)=>v.number===s.versions.length-i))?{status:200,rows:r.data}:{status:502,rows:null};
  }catch{return {status:0,rows:null};}
}
function route(folder:string){return "/api/closing-folders/"+encodeURIComponent(folder)+"/document-library";}
export type DocumentEdit={commandId:string;expectedRevision:number;action:"LINK"|"UNLINK"|"MOVE"|"ARCHIVE";workpaperId:string|null;fromWorkpaperId?:string;reason:string};
export async function libraryMutation(t:ActiveTenant,folder:string,body:FormData|DocumentEdit,original?:string) {
  const multipart=body instanceof FormData;
  try {const res=await requestJson(route(folder)+(original?"/"+encodeURIComponent(original)+"/decisions":""),{method:"POST",
    headers:{"X-Tenant-Id":t.tenantId,...(multipart?{}:{"Content-Type":"application/json"})},body:multipart?body:JSON.stringify(body)});
    if(!res.ok)return {status:res.status,result:null};
    const r=receipt.safeParse(await res.json());
    const expected=multipart?Number(body.get("expectedRevision")??0):body.expectedRevision;
    const required=original??(multipart?body.get("seriesId"):null);
    return r.success && r.data.revision===expected+1 && (!required || r.data.seriesId===required)?{status:200,result:r.data}:{status:502,result:null};
  }catch{return {status:0,result:null};}
}
