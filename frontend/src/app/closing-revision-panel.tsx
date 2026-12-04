import {useEffect,useRef,useState} from "react";
import {ClosingActivityPanel} from "./closing-activity-panel";
import {Button} from "../components/ui/button";
import type {ActiveTenant} from "../lib/api/me";
import {openRevision,readRevisions,type ClosingRevision} from "../lib/api/closing-review";
import type {ExportPack} from "../lib/api/exports";

export function ClosingRevisionPanel({tenant,folder,packs,allowed,onOpened,activityEnabled}:{activityEnabled?:boolean;tenant:ActiveTenant;folder:string;packs:ExportPack[];
  allowed:boolean;onOpened:()=>void}) {
  const [history,setHistory]=useState<ClosingRevision[]|null>(null);
  const [selected,setSelected]=useState(""),[reason,setReason]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const generation=useRef(0),pending=useRef(false);
  useEffect(()=>{
    const current=++generation.current;
    void readRevisions(tenant,folder).then(r=>{if(current===generation.current){setHistory(r.ok?r.value:null);setError(r.ok?"":"Les révisions sont indisponibles.");}});
    return ()=>{generation.current++;};
  },[tenant,folder]);
  async function save(){
    if(!allowed || pending.current || !history || !reason.trim() || !packs.some(p=>p.exportPackId===selected))return;
    const n=generation.current,id=crypto.randomUUID(),expected=history.at(-1)?.number ?? 0;
    setBusy(true);pending.current=true;
    try {
      const result=await openRevision(tenant,folder,id,selected,expected,reason.trim());
      if(n!==generation.current)return;
      const fresh=await readRevisions(tenant,folder);
      if(n!==generation.current)return;
      setHistory(fresh.ok?fresh.value:null);
      if(result.ok && result.value.commandId===id && result.value.number===expected+1 && result.value.referencePack===selected) {
        setReason("");setSelected("");setError("");onOpened();
      } else setError("Ouverture non confirmée. Vérifiez les révisions avant de reprendre.");
    } finally {pending.current=false;if(generation.current===n)setBusy(false);}
  }
  const latest=history?.at(-1);
  return <section className="grid gap-2 rounded border p-3"><h4>Révisions après remise</h4>{error && <p role="alert">{error}</p>}
    {history && <><ul>{history.map(rev=><li key={rev.commandId}>Révision {rev.number} · {rev.reason} · {rev.openedAt} · Ouverte par {rev.actorId}
      {activityEnabled && <ClosingActivityPanel tenant={tenant} folder={folder} object={{kind:"CLOSING_REVISION",id:rev.commandId}}/>}
      <p>Référence · {packs.find(p=>p.exportPackId===rev.referencePack)?.fileName ?? "Pack indisponible"}</p>
      {rev.packs.map(p=><p key={p}>Nouvelle génération · {packs.find(candidate=>candidate.exportPackId===p)?.fileName ?? "Pack indisponible"}</p>)}</li>)}</ul>
      {allowed && <fieldset disabled={busy} className="grid gap-2"><label>Pack déjà remis <select value={selected} onChange={e=>setSelected(e.target.value)}>
        <option value="">Choisir la version remise</option>{packs.filter(p=>!history.some(v=>v.referencePack===p.exportPackId) && (!latest || latest.packs.includes(p.exportPackId))).map(p=>
          <option key={p.exportPackId} value={p.exportPackId}>{p.fileName} · {p.createdAt}</option>)}</select></label>
        <label>Motif de la révision <input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <Button type="button" disabled={!selected || !reason.trim()} onClick={()=>void save()}>Ouvrir une révision</Button></fieldset>}</>}
  </section>;
}
