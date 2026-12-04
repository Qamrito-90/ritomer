import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import type {ActiveTenant} from "../lib/api/me";
import {createSuccessor,readSuccessor,readPeriodProposals,type SuccessorPreview,type PeriodProposals} from "../lib/api/closing-folder-successor";
import type {BatchMappingCommand,BatchMappingOutcome} from "../lib/api/manual-mapping";

export function ClosingFolderSuccessorPanel({tenant,folder,allowed}:{tenant:ActiveTenant;folder:string;allowed:boolean}) {
  const [open,setOpen]=useState(false),[preview,setPreview]=useState<SuccessorPreview|null>(null);
  const [form,setForm]=useState({name:"",externalRef:"",start:"",end:""});
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false),[refresh,reload]=useState(0);
  const epoch=useRef(0),sending=useRef(false);
  useEffect(()=>()=>{epoch.current++;},[]);
  useEffect(()=>{
    if(!open)return;
    let active=true;
    void readSuccessor(tenant,folder).then(value=>{
      if(!active)return;
      setPreview(value);
      if(value)setForm({name:value.name,externalRef:value.externalRef??"",start:value.start,end:value.end});
      else setMessage("Les exercices liés sont indisponibles.");
    });
    return ()=>{active=false;};
  },[open,tenant,folder,refresh]);
  async function create() {
    if(!preview || !allowed || sending.current)return;
    sending.current=true;setBusy(true);const generation=epoch.current;
    const result=await createSuccessor(tenant,folder,{...form,name:form.name.trim(),externalRef:form.externalRef.trim()||null,
      sourceUpdatedAt:preview.sourceUpdatedAt,commandId:crypto.randomUUID()});
    if(generation!==epoch.current)return;
    setMessage(result?"Exercice créé. Vous pouvez ouvrir le nouveau dossier.":"Création non confirmée. Vérifiez les exercices liés.");
    setPreview(null);reload(n=>n+1);sending.current=false;setBusy(false);
  }
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Exercices liés</summary>
    {preview?.links.map(l=><p key={l.target}><Link to={"/closing-folders/"+(l.source===folder?l.target:l.source)}>
      {l.source===folder?"Exercice suivant · "+l.intent.start+" – "+l.intent.end:"Ouvrir l’exercice précédent"}</Link></p>)}
    {allowed && preview && !preview.links.some(l=>l.source===folder) && <form onSubmit={e=>{e.preventDefault();void create();}} className="grid gap-2">
      <h4>Préparer l’exercice suivant</h4><label>Nom du dossier<input required maxLength={200} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
      <label>Référence externe<input maxLength={200} value={form.externalRef} onChange={e=>setForm({...form,externalRef:e.target.value})}/></label>
      <label>Début<input type="date" required value={form.start} onChange={e=>setForm({...form,start:e.target.value})}/></label>
      <label>Fin<input type="date" min={form.start} required value={form.end} onChange={e=>setForm({...form,end:e.target.value})}/></label>
      <p>Le nouveau dossier aura sa propre balance. Après son premier import, vous pourrez confirmer les affectations proposées.</p>
      <button disabled={busy}>Créer cet exercice</button></form>}
    {message && <p role="status">{message}</p>}</details>;
}

export function PriorMappingPanel({tenant,folder,writable,onBatch}:{tenant:ActiveTenant;folder:string;writable:boolean;
  onBatch:(command:BatchMappingCommand)=>Promise<BatchMappingOutcome>}) {
  const [open,setOpen]=useState(false),[data,setData]=useState<PeriodProposals|null>(null),[target,setTarget]=useState("");
  const [selected,select]=useState<string[]>([]),[message,setMessage]=useState(""),[loading,setLoading]=useState(false),[refresh,reload]=useState(0);
  const epoch=useRef(0),pending=useRef(false);
  useEffect(()=>()=>{epoch.current++;},[]);
  useEffect(()=>{
    if(!open)return;
    let active=true;setLoading(true);
    void readPeriodProposals(tenant,folder).then(result=>{if(active){setData(result);select([]);setLoading(false);if(!result)setMessage("Propositions indisponibles.");}});
    return ()=>{active=false;};
  },[tenant,folder,open,refresh]);
  const rows=data?.proposals.filter(p=>p.prior.targetCode===target)??[];
  async function confirm() {
    if(!writable || !selected.length || !data?.importVersion || pending.current)return;
    pending.current=true;setLoading(true);const generation=epoch.current;
    try {
    const outcome=await onBatch({importVersion:data.importVersion,taxonomyVersion:data.taxonomyVersion,targetCode:target,
      accounts:rows.filter(p=>selected.includes(p.prior.accountCode)).map(p=>({accountCode:p.prior.accountCode,expectedTarget:p.expectedTarget}))});
    if(epoch.current!==generation)return;
    setMessage(outcome.kind==="applied"?"Affectations enregistrées.":"Affectations non confirmées. Relisez les propositions actualisées.");
    } catch {if(epoch.current===generation)setMessage("Résultat non confirmé. Relisez les propositions actualisées.");}
    finally {if(epoch.current===generation){pending.current=false;select([]);reload(n=>n+1);}}
  }
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Propositions de l’exercice précédent</summary>
    {data && !data.proposals.length && <p>Aucune proposition disponible sur l’import courant.</p>}
    {data && data.proposals.length>0 && <><label>Rubrique proposée<select value={target} onChange={e=>{setTarget(e.target.value);select([]);}}>
      <option value="">Choisir une rubrique</option>{Array.from(new Set(data.proposals.map(p=>p.prior.targetCode))).map(code=><option key={code}>{code}</option>)}</select></label>
      <ul>{rows.map(p=><li key={p.prior.accountCode}><label><input type="checkbox" checked={selected.includes(p.prior.accountCode)}
        disabled={loading || !writable || !p.selectable || p.expectedTarget!==null || (selected.length>=500 && !selected.includes(p.prior.accountCode))}
        onChange={e=>select(e.target.checked?[...selected,p.prior.accountCode]:selected.filter(c=>c!==p.prior.accountCode))}/>
        {p.prior.accountCode} · {p.expectedTarget??"Sans affectation"} → {p.prior.targetCode} · import précédent v{p.prior.sourceImportVersion}
        {p.deprecated?" · rubrique dépréciée":""}{!p.selectable?" · indisponible":""}</label></li>)}</ul>
      {selected.length>0 && <button type="button" disabled={loading || !writable} onClick={()=>void confirm()}>Confirmer {selected.length} affectation(s) vers {target}</button>}</>}
    {message && <p role="status">{message}</p>}</details>;
}
