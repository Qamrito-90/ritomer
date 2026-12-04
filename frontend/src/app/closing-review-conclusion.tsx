import {useCallback,useEffect,useRef,useState} from "react";
import type {ActiveTenant} from "../lib/api/me";
import {readReview,concludeReview,resolveCorrection,type ClosingReview} from "../lib/api/closing-review";
import {ClosingActivityPanel} from "./closing-activity-panel";
import {Button} from "../components/ui/button";

export function ClosingReviewConclusion({tenant,folder,allowed,active,onChanged,activityEnabled}:{activityEnabled?:boolean;tenant:ActiveTenant;folder:string;allowed:boolean;active:boolean;onChanged?:()=>void}) {
  const [state,setState]=useState<ClosingReview|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [request,setRequest]=useState(""),[target,setTarget]=useState(""),[reason,setReason]=useState("");
  const lifetime=useRef(0),attempt=useRef(0),sending=useRef(false);
  useEffect(()=>()=>{lifetime.current++;attempt.current++;},[]);
  const reload=useCallback(async()=>{
    const n=++attempt.current;
    const result=await readReview(tenant,folder);
    if (n!==attempt.current)return;
    setState(result.ok?result.value:null);setError(result.ok?"":"La conclusion est indisponible pour ce dossier.");
  },[tenant,folder]);
  useEffect(()=>{if(active)void reload();},[active,reload]);
  async function conclude() {
    if (!state || !allowed || state.current || state.blockers.length || sending.current)return;
    const generation=lifetime.current,command=crypto.randomUUID();
    sending.current=true;setBusy(true);
    try {
      const response=await concludeReview(tenant,folder,command,state.basisHash);
      if(lifetime.current!==generation)return;
      await reload(); onChanged?.();
      if(lifetime.current===generation && (!response.ok || response.value.commandId!==command || response.value.basisHash!==state.basisHash))
        setError("La conclusion n’a pas été confirmée. Consultez l’état relu avant de reprendre.");
    } finally {sending.current=false;if(lifetime.current===generation)setBusy(false);}
  }
  async function resolve() {
    if(!allowed || !state || !reason.trim() || !request || !target || sending.current)return;
    const gen=lifetime.current;const id=crypto.randomUUID();sending.current=true;setBusy(true);
    try{
      const r=await resolveCorrection(tenant,folder,{commandId:id,requestId:request,targetPaper:target,reason:reason.trim(),basisHash:state.basisHash});
      if(lifetime.current!==gen)return;
      setTarget("");setRequest("");setReason("");await reload(); onChanged?.();
      if(lifetime.current===gen && (!r.ok || r.value.command.commandId!==id))setError("Traitement non confirmé. Vérifiez la demande.");
    }finally{sending.current=false;if(lifetime.current===gen)setBusy(false);}
  }
  return <section aria-label="Conclusion de revue" className="grid gap-2 rounded border p-3"><h4>Conclusion de revue</h4>
    {error && <p role="alert">{error}</p>}
    {state && <><p>{state.current?"Revue terminée":state.history.length?"À revoir":"En attente de conclusion"}</p>
      {state.blockers.map(b=><p key={b}>{b}</p>)}
      {state.historical.length>0 && <section><h5>Corrections de rubriques sorties de la structure</h5>
        <ul>{state.historical.map(h=><li key={h.requestId}>{h.anchor} · {h.resolved?"Traitée sur une justification courante":"À traiter"}</li>)}</ul>
        {allowed && state.historical.some(h=>!h.resolved) && <fieldset disabled={busy} className="grid gap-2"><label>Demande à traiter<select value={request} onChange={e=>setRequest(e.target.value)}>
          <option value="">Choisir la demande</option>{state.historical.filter(h=>!h.resolved).map(h=><option key={h.requestId} value={h.requestId}>{h.anchor}</option>)}</select></label>
          <label>Justification revue sur la base actuelle<select value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choisir la justification</option>
          {state.reviewedTargets.map(t=><option value={t.paper} key={t.paper}>{t.anchor}</option>)}</select></label>
          <label>Où la correction a-t-elle été traitée ?<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
          <button type="button" disabled={!target || !request || !reason.trim()} onClick={()=>void resolve()}>Enregistrer le traitement</button></fieldset>}
        {state.resolutions.map(r=><p key={r.command.commandId}>{r.at} · {r.command.reason} · {r.actor}</p>)}</section>}
      {state.changedObjects.length>0 && <p>Changements depuis la conclusion · {state.changedObjects.join(", ")}</p>}
      {allowed && !state.current && <Button type="button" disabled={busy || !!state.blockers.length} onClick={()=>void conclude()}>Terminer la revue</Button>}
      <details><summary>Historique des conclusions</summary><ul>{state.history.map(h=><li key={h.commandId}>{h.savedAt} · version {h.basisHash.slice(0,12)}{activityEnabled && <ClosingActivityPanel tenant={tenant} folder={folder} object={{kind:"CLOSING_REVIEW",id:h.commandId}}/>}</li>)}</ul></details></>}
  </section>;
}
