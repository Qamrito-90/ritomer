import { useEffect,useState } from "react";
import type { ManualMappingProjection } from "../lib/api/manual-mapping";
import type { ClosingWorkpapersReadModel, WorkpaperReadModelItem } from "../lib/api/workpapers";
import { getReadableDocumentId } from "./workpapers-panel/model";
import { signedAccountBalance } from "./manual-mapping-workspace";

const statusLabels = {
  DRAFT: "Brouillon", READY_FOR_REVIEW: "Prête pour revue", CHANGES_REQUESTED: "À reprendre", REVIEWED: "Revue terminée"
};
const verification = { VERIFIED:"Vérifiée", UNVERIFIED:"À vérifier", REJECTED:"Rejetée" };

export function indexedDocuments(items: WorkpaperReadModelItem[]) {
  const documents = new Map<string, {document: WorkpaperReadModelItem["documents"][number]; anchors: WorkpaperReadModelItem[]}>();
  for (const item of items) {
    item.documents.forEach((document, index) => {
      const id = getReadableDocumentId(document) ?? item.anchorCode + "/" + index;
      const found = documents.get(id);
      if (!found) documents.set(id, {document,anchors:[item]});
      else if (!found.anchors.some(old => old.anchorCode === item.anchorCode)) found.anchors.push(item);
    });
  }
  return documents;
}

export function WorkpaperIndex({workpapers,mapping,selected,onSelect,onClear,library,currency,queueRequest}: {
  queueRequest?:string;currency?:string|null;library?:import("react").ReactNode;
  workpapers: ClosingWorkpapersReadModel; mapping: ManualMappingProjection|null; selected: string|null;
  onSelect:(kind:"account"|"anchor", code:string)=>void; onClear:()=>void;
}) {
  const [view,setView] = useState<"Comptes"|"Rubriques"|"Pièces">("Comptes");
  const [query,setQuery] = useState("");
  const [libraryVisited, setLibraryVisited] = useState(false);
  const [criteria,setCriteria] = useState<Record<string,{query:string;stage:string;waiting:boolean}>>({});
  const [stage,setStage]=useState("");
  const [waiting,setWaiting] = useState(false);
  useEffect(()=>{if(queueRequest){setView("Comptes");setStage("");setQuery("");setWaiting(true);}},[queueRequest]);
  const search = (text:string)=>text.toLocaleLowerCase("fr").includes(query.trim().toLocaleLowerCase("fr"));
  const anchors = workpapers.items.filter(i=>i.isCurrentStructure);
  const byAccount = new Map<string, WorkpaperReadModelItem[]>();
  for (const item of anchors) for (const code of item.accountCodes ?? []) byAccount.set(code,[...(byAccount.get(code) ?? []),item]);
  const current = mapping && mapping.closingFolderId === workpapers.closingFolderId && mapping.latestImportVersion === workpapers.latestImportVersion ? mapping : null;
  const balance = new Map(current?.lines.map(line=>[line.accountCode,line]));
  const accountCodes = Array.from(new Set([...balance.keys(),...byAccount.keys()])).sort();
  const documents = indexedDocuments(anchors);
  const status = (item:WorkpaperReadModelItem) => item.decisionOnCurrentBasis===false ? "À revoir" : item.workpaper ? statusLabels[item.workpaper.status] : "À documenter";
  const queue=(item:WorkpaperReadModelItem)=>item.decisionOnCurrentBasis===false?"waiting":item.workpaper?.status==="READY_FOR_REVIEW"?"ready":item.workpaper?.status==="REVIEWED"?"reviewed":"waiting";
  const count=(group:string)=>anchors.filter(item=>queue(item)===group).length;
  return <section className="grid min-w-0 gap-3" aria-label="Index des justifications">
    <div className="flex flex-wrap gap-3">{(["Comptes","Rubriques","Pièces"] as const).map(tab=>
      <button key={tab} type="button" aria-pressed={view===tab} onClick={()=>{
        if (tab === view) return;
        if (tab === "Pièces") setLibraryVisited(true);
        setCriteria(old => ({...old, [view]: {query,stage,waiting}}));
        setView(tab);setQuery(criteria[tab]?.query ?? "");setWaiting(criteria[tab]?.waiting ?? false);setStage(criteria[tab]?.stage ?? "");
      }}>{tab}</button>)}</div>
    <div className="flex flex-wrap gap-3">{(view !== "Pièces" || !library) && <label>Rechercher dans {view.toLocaleLowerCase("fr")} <input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
      {view!=="Pièces" && <label>État de la justification<select value={stage} onChange={e=>{setStage(e.target.value);setWaiting(false);}}><option value="">Tous</option><option>Prête pour revue</option><option>Revue terminée</option><option>À revoir</option><option>À documenter</option><option>À reprendre</option></select></label>}
      {view!=="Pièces" && <label><input type="checkbox" checked={waiting} onChange={e=>{setWaiting(e.target.checked);setStage("");}}/> À traiter ({count("waiting")})</label>}
      {view!=="Pièces" && <><button type="button" aria-pressed={stage==="Prête pour revue"} onClick={()=>{setStage(stage==="Prête pour revue"?"":"Prête pour revue");setWaiting(false);}}>Prêtes pour revue ({count("ready")})</button><button type="button" aria-pressed={stage==="Revue terminée"} onClick={()=>{setStage(stage==="Revue terminée"?"":"Revue terminée");setWaiting(false);}}>Revues ({count("reviewed")})</button></>}</div>
    {view==="Comptes" && <div className="overflow-x-auto"><table className="workspace-table"><caption className="sr-only">Justifications par compte</caption>
      <thead><tr><th>Compte</th><th>Solde importé</th><th>Rubrique et justification</th></tr></thead>
      <tbody>{accountCodes.filter(code=>search(code+" "+(balance.get(code)?.accountLabel??""))).map(code=>{
        const matches=byAccount.get(code) ?? [], line=balance.get(code);
        const item=matches.length===1?matches[0]:undefined;
        if(stage && (!item || status(item)!==stage))return null;
        if (waiting && (!item || queue(item)!=="waiting")) return null;
        return <tr key={code}><td>{item ? <button type="button" onClick={()=>onSelect("account",code)}>{code} {line?.accountLabel}</button> : <span>{code} {line?.accountLabel}</span>}</td>
          <td>{line ? signedAccountBalance(line.debit,line.credit,currency) : "Indisponible"}</td>
          <td>{item ? item.anchorLabel+" · "+status(item)+" · Compte contributeur de la rubrique sur la balance v"+workpapers.latestImportVersion : matches.length ? "Rattachement à vérifier" : "Sans justification liée"}</td></tr>;
      })}</tbody></table></div>}
    {view==="Rubriques" && <ul>{anchors.filter(i=>(!stage || status(i)===stage) && search(i.anchorLabel+" "+i.anchorCode) && (!waiting || queue(i)==="waiting")).map(i=>
      <li key={i.anchorCode}><button type="button" onClick={()=>onSelect("anchor",i.anchorCode)}>{i.anchorLabel} · {status(i)}</button> · Rubrique du périmètre courant · {i.accountCodes?.length ?? 0} compte(s)</li>)}</ul>}
    {libraryVisited && library && <div hidden={view!=="Pièces"}>{library}</div>}
    {view==="Pièces" && !library && <><p>{documents.size} pièce(s) dans les rubriques courantes</p><ul>{Array.from(documents).filter(([,entry])=>
      search([entry.document.fileName,entry.document.sourceLabel,verification[entry.document.verificationStatus],...entry.anchors.map(i=>i.anchorLabel)].join(" "))).map(([key,{document,anchors:linked}])=>
      <li key={key}><strong>{document.fileName}</strong> · {verification[document.verificationStatus]} · {document.sourceLabel}
        {linked.map(i=><button type="button" key={i.anchorCode} className="ml-2" onClick={()=>onSelect("anchor",i.anchorCode)}>Ouvrir dans {i.anchorLabel}</button>)}</li>)}</ul></>}
    {selected && <button type="button" onClick={onClear}>Fermer la fiche et revenir à la liste</button>}
  </section>;
}
