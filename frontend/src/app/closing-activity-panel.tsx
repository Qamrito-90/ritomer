import {useEffect,useRef,useState} from "react";
import {readActivity,type ClosingActivity} from "../lib/api/closing-activity";
import type {ActiveTenant} from "../lib/api/me";
const labels:Record<string,string>={"CLOSING_FOLDER.CREATED":"Dossier créé","CLOSING_FOLDER.UPDATED":"Dossier modifié","CLOSING_FOLDER.ARCHIVED":"Dossier archivé",
  "BALANCE_IMPORT.CREATED":"Balance importée","MANUAL_MAPPING.CREATED":"Affectation créée","MANUAL_MAPPING.UPDATED":"Affectation modifiée","MANUAL_MAPPING.DELETED":"Affectation retirée",
  "WORKPAPER.CREATED":"Justification créée","WORKPAPER.UPDATED":"Justification modifiée","WORKPAPER.REVIEW_STATUS_CHANGED":"Décision de revue",
  "DOCUMENT.CREATED":"Pièce déposée","DOCUMENT.VERIFICATION_UPDATED":"Vérification de pièce","EXPORT_PACK.CREATED":"Pack généré",
  "adjustment.draft.saved":"Brouillon enregistré","adjustment.draft.discarded":"Brouillon écarté","adjustment.applied":"Écriture appliquée","adjustment.reversed":"Contrepassation",
  "adjustment.journal.prepared":"Bouclement préparé","closing.review.correction.linked":"Correction traitée sur une autre justification","closing.review.concluded":"Revue terminée","closing.revision.opened":"Révision ouverte","closing.successor.created":"Exercice suivant créé",
  "mapping.flag.opened":"Compte signalé","mapping.flag.resolved":"Signalement résolu","document.library.uploaded":"Original déposé","document.library.replaced":"Nouvelle version de pièce",
  "document.library.linked":"Rattachement modifié","document.library.archived":"Pièce archivée"};
export function ClosingActivityPanel({tenant,folder,object}:{tenant:ActiveTenant;folder:string;object?:{kind:string;id:string}}) {
  const [open,setOpen]=useState(false),[rows,setRows]=useState<ClosingActivity[]>([]),[error,setError]=useState(false),[more,setMore]=useState(false);
  const [cursor,next]=useState<ClosingActivity>(),[selected,select]=useState<{kind:string;id:string}>(),[busy,setBusy]=useState(false);
  const [family,setFamily]=useState("");
  const [retry,setRetry]=useState(0);
  const generation=useRef(0);
  useEffect(()=>{
    if(!open)return;
    const id=++generation.current;setBusy(true);setError(false);
    void readActivity(tenant,folder,cursor,object??selected,family).then(result=>{
      if(generation.current!==id)return;setBusy(false);
      if(result==="denied"){setRows([]);setMore(false);setError(true);return;}
      setError(!result);
      if(result){setRows(old=>cursor?[...old,...result]:result);setMore(result.length===25);}
    });
    return ()=>{generation.current++;};
  },[open,folder,tenant,cursor,selected,retry,family,object?.kind,object?.id]);
  function scope(object?:{kind:string;id:string}){setRows([]);next(undefined);select(object);setMore(false);}
  return <details onToggle={e=>{setOpen(e.currentTarget.open);if(!e.currentTarget.open)scope();}}><summary>{object?"Historique de cet objet":"Activité du dossier"}</summary>
    {!object && !selected && <label>Famille d’activité <select value={family} onChange={e=>{scope();setFamily(e.target.value);}}><option value="">Toutes</option>{Object.entries({FOLDER:"Dossier",IMPORT:"Imports",MAPPING:"Mapping",JOURNAL:"Écritures",WORKPAPER:"Justifications",DOCUMENT:"Pièces",REVIEW:"Revue",EXPORT:"Packs"}).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
    {selected && <button type="button" onClick={()=>scope()}>Revenir à toute l’activité</button>}
    {error && <p role="alert">Historique indisponible. {!more && <button type="button" onClick={()=>setRetry(n=>n+1)}>Réessayer</button>}</p>}{busy && <p role="status">Chargement de l’activité…</p>}
    {!error && !busy && !rows.length && <p>Aucune activité enregistrée pour cette sélection.</p>}
    <ol>{rows.map(row=><li key={row.id}><time dateTime={row.at}>{new Date(row.at).toLocaleString("fr-CH")}</time> · {labels[row.action]??row.action} · {row.actor??"Auteur non renseigné"}
      {row.accountCode && " · Compte "+row.accountCode}{row.anchorCode && " · "+row.anchorCode}{row.version && " · v"+row.version}{row.decision && " · "+row.decision}
      {(row.before || row.after) && <details><summary>Voir le changement</summary><p>Avant · {row.before??"Aucun"}<br/>Après · {row.after??"Aucun"}</p></details>}
      {!object && !selected && <button type="button" onClick={()=>scope({kind:row.objectType,id:row.objectId})}>Historique de cet objet</button>}</li>)}</ol>
    {more && <button type="button" disabled={busy} onClick={()=>error?setRetry(n=>n+1):next(rows[rows.length-1])}>Afficher les événements précédents</button>}</details>;
}
