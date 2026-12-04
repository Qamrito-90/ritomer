import {useEffect,useState} from "react";
import type {ActiveTenant} from "../lib/api/me";
import {readFlags,type MappingReviewFlag} from "../lib/api/mapping-review-flags";
import type { WorkpapersShellState } from "../lib/api/workpapers";
import {getReadableDocumentId} from "./workpapers-panel/model";

export function ClosingReviewQueue({state,onOpen,onRetry}:{state:WorkpapersShellState;onRetry?:()=>void;onOpen:(anchor:string,doc?:string)=>void}) {
  if (state.kind === "loading") return <p role="status">Lecture des justifications en cours.</p>;
  if (state.kind !== "ready") {
    const unavailable = {auth_required:"Session expirée.",forbidden:"Accès à la file de revue refusé.",not_found:"Dossier inaccessible."};
    const stop = state.kind in unavailable;
    return <p role="status">{stop ? unavailable[state.kind as keyof typeof unavailable] : "La file de revue est indisponible."}
      {!stop && onRetry && <button type="button" onClick={onRetry}>Relire la file de revue</button>}</p>;
  }
  const items=state.workpapers.items.filter(item=>item.isCurrentStructure && (
    item.decisionOnCurrentBasis===false || item.workpaper?.status==="READY_FOR_REVIEW" || item.workpaper?.status==="CHANGES_REQUESTED" ||
    item.documents.some(doc=>doc.verificationStatus==="UNVERIFIED")));
  return <section className="grid gap-2" aria-label="File de revue"><h4 className="text-lg font-semibold">File de revue</h4>{items.length>0 && <p>À traiter · Justifications et pièces en attente d’une décision humaine.</p>}
    {items.length===0 ? <p>Aucun objet en attente de revue.</p> : <ul>{items.map(item=><li key={item.anchorCode} className="mb-2 grid gap-1">
      {item.decisionOnCurrentBasis===false && <button type="button" onClick={()=>onOpen(item.anchorCode)}>À revoir · {item.anchorLabel}</button>}
      {["READY_FOR_REVIEW","CHANGES_REQUESTED"].includes(item.workpaper?.status??"") &&
        <button type="button" className="text-left" onClick={()=>onOpen(item.anchorCode)}>
          {item.workpaper?.status==="CHANGES_REQUESTED"?"À reprendre":"Prête pour revue"} · {item.anchorLabel}</button>}
      {item.documents.filter(doc=>doc.verificationStatus==="UNVERIFIED").map((doc,index)=>{
        const id=getReadableDocumentId(doc);
        return <button key={id??index} type="button" disabled={!id} className="text-left" onClick={()=>id&&onOpen(item.anchorCode,id)}>
          Pièce à vérifier · {doc.fileName} · {item.anchorLabel}</button>;
      })}
    </li>)}</ul>}
  </section>;
}

export function ReviewMappingFlags({tenant,folder,onOpen}:{tenant:ActiveTenant;folder:string;onOpen:(code:string)=>void}) {
  const [flags,setFlags]=useState<MappingReviewFlag[]|null>(null);
  useEffect(()=>{let current=true;void readFlags(tenant,folder).then(r=>{if(current)setFlags(r?.flags.filter(f=>f.opened)??null);});
    return ()=>{current=false;};},[tenant,folder]);
  if(!flags)return <p>Signalements de comptes indisponibles.</p>;
  return flags.length>0?<section><h4>Comptes à examiner</h4><ul>{flags.map(f=><li key={f.commandId}>
    <button type="button" onClick={()=>onOpen(f.accountCode)}>{f.accountCode} · {f.reason}</button></li>)}</ul></section>:null;
}
