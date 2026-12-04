import {ClosingActivityPanel} from "./closing-activity-panel";
import {useUnsavedWork} from "./dossier-view-preferences";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { listDrafts, previewDraft, saveDraft, type JournalDraft, type JournalPreview, type DraftEdit } from "../lib/api/adjustment-journal";
import {discardDraft, confirmPosting, declarePreparation, postingHistory, preparationBasis, previewPosting,
  type PostedAdjustment, type PostingIntent, type PreparationState} from "../lib/api/adjustment-journal";
import type { ActiveTenant } from "../lib/api/me";
import type { ClosingFolderSummary } from "../lib/api/closing-folders";
import type { ManualMappingProjection } from "../lib/api/manual-mapping";

function explain(status: number) {
  if (status === 401 || status === 403) return "Accès au journal refusé.";
  if (status === 404) return "Le journal est indisponible pour ce dossier.";
  if (status === 409) return "La base ou le brouillon a changé. Relisez le journal.";
  if (status === 422) return "Vérifiez la date, les comptes, les montants et l’équilibre de l’écriture.";
  return "Résultat indisponible. Relisez le journal avant de reprendre.";
}
const blankLine = () => ({ accountCode: "", debit: "0", credit: "0" });
const decimal = /^\d+(\.\d+)?$/;

export {journalTotals} from "../lib/api/adjustment-journal";
import {journalTotals} from "../lib/api/adjustment-journal";
export function AdjustmentJournalPanel({ active, tenant, folder, mapping, writable, onChanged, activityEnabled,currency,units,requestedAccount,requestedPosting,postingEnabled=false }: {
  active: boolean; tenant: ActiveTenant; folder: ClosingFolderSummary; mapping: ManualMappingProjection | null; writable: boolean;
  units?:ReadonlyMap<number,string|null|undefined>;postingEnabled?:boolean;activityEnabled?:boolean;currency?:string|null;requestedAccount?:string;requestedPosting?:string;
  onChanged?:()=>void|Promise<void>;
}) {
  const unit=(version:number)=>units?.get(version)??(version===mapping?.latestImportVersion?currency:null)??"Devise non renseignée";
  const [items, setItems] = useState<JournalDraft[] | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<JournalDraft | null>(null);
  const [preview, setPreview] = useState<JournalPreview | null>(null);
  const [dirty, setDirty] = useState(false);
  useUnsavedWork(dirty);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const [accountFilter, setAccountFilter] = useState("");
  useEffect(()=>{if(active && requestedAccount)setAccountFilter(requestedAccount);},[active,requestedAccount]);
  const [statusFilter,setStatusFilter] = useState("");
  const [history,setHistory] = useState<PostedAdjustment[]|null>(null);
  const [preparation,setPreparation] = useState<PreparationState|null>(null);
  const [posted,setPosted] = useState<PostedAdjustment|null>(null);
  useEffect(()=>{
    if (active && requestedPosting && history) setPosted(history.find(p=>p.id===requestedPosting && p.lines.some(l=>l.accountCode===requestedAccount))??null);
  },[active,history,requestedPosting,requestedAccount]);
  const [reason,setReason] = useState("");
  const [correctionDate,setCorrectionDate] = useState(folder.periodEndOn);
  const [confirmation,setConfirmation] = useState<{intent:PostingIntent; hash:string; command:string}|null>(null);
  const [notice,setNotice] = useState("");
  const [preparationReason,setPreparationReason] = useState("");
  const mounted = useRef(false);
  const loadId = useRef(0);
  const pending = useRef(false);
  const command = useRef<string | null>(null);
  const load = useCallback(async () => {
    const id = ++loadId.current;
    const result = await listDrafts(tenant, folder.id);
    if (!mounted.current || id !== loadId.current) return;
    if (result.ok) {
      setItems(result.value); setError("");
      if (!postingEnabled) {setHistory(null);setPreparation(null);return;}
      const posts = await postingHistory(tenant,folder.id);
      if (!mounted.current || id!==loadId.current) return;
      setHistory(posts.ok ? posts.value : null);
      if (!posts.ok) { setPreparation(null);setConfirmation(null);setPosted(null);return; }
      const basis = await preparationBasis(tenant,folder.id);
      if (mounted.current && id===loadId.current) setPreparation(basis.ok ? basis.value : null);
    }
    else { setItems(null); setPreview(null); setError(explain(result.status));
      setHistory(null);setPreparation(null);setPosted(null);setConfirmation(null);
      if ([401,403,404].includes(result.status)) { setDraft(null); setDirty(false); }
    }
  }, [tenant, folder.id,postingEnabled]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (active) void load(); }, [active, load]);
  useEffect(() => { setPreview(null);setConfirmation(null); }, [mapping?.latestImportVersion]);

  const autosave=useRef<()=>Promise<void>>(async()=>{});
  useEffect(()=>{autosave.current=save;});
  useEffect(()=>{
    if(!active || !writable || !dirty || !draft || draft.importVersion!==mapping?.latestImportVersion ||
       !draft.date || !draft.lines.every(l=>l.accountCode && decimal.test(l.debit) && decimal.test(l.credit)))return;
    const timer=window.setTimeout(()=>void autosave.current(),1500);
    return ()=>window.clearTimeout(timer);
  },[active,writable,dirty,draft,mapping?.latestImportVersion]);

  function select(next: JournalDraft | null) {
    if (dirty && !window.confirm("Abandonner les modifications du brouillon ?")) return;
    setReason("");setDraft(next); setPosted(null);setConfirmation(null);setNotice("");setDirty(false); setError(""); setPreview(null); command.current = null;
    return true;
  }
  function edit(next: JournalDraft) {
    setDraft(next);setNotice(""); setDirty(true); setPreview(null);setConfirmation(null); setError(""); command.current = null;
  }
  async function save() {
    if (!writable || !draft || !dirty || pending.current || !items) return;
    pending.current = true; setBusy(true);setNotice("Enregistrement du brouillon…"); ++loadId.current;
    const edit: DraftEdit = {
      commandId: command.current ?? crypto.randomUUID(), expectedRevision: draft.revision,
      importVersion: draft.importVersion, replacementFor:draft.replacementFor, date: draft.date, description: draft.description, lines: draft.lines
    };
    command.current = edit.commandId;
    try {
      const result = await saveDraft(tenant, folder.id, draft.draftId, edit);
      if (!mounted.current) return;
      if (!result.ok) { setNotice("");setError(explain(result.status)); if ([401,403].includes(result.status)) { setItems(null); setDraft(null); } return; }
      if (result.value.draftId !== draft.draftId || result.value.revision !== draft.revision + 1 || result.value.importVersion !== draft.importVersion) {
        setError("Réponse incohérente. Relisez le journal."); return;
      }
      setDraft(result.value);setNotice("Brouillon enregistré."); setDirty(false); command.current = null;
      setItems(current => [result.value, ...(current ?? []).filter(d => d.draftId !== result.value.draftId)]);
      if (history) await load();
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  async function inspect() {
    if (!draft || dirty || pending.current) return;
    pending.current = true; setBusy(true); setError(""); setPreview(null);
    try {
      const result = await previewDraft(tenant, folder.id, draft);
      if (!mounted.current) return;
      if (result.ok && result.value.basis.importVersion === draft.importVersion) setPreview(result.value);
      else setError(explain(result.ok ? 502 : result.status));
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  async function getConfirmation(intent:PostingIntent) {
    if (!writable || history===null || dirty || pending.current) return;
    pending.current=true;setBusy(true);setConfirmation(null);setPreview(null);setError("");setNotice("");
    try {
      const result=await previewPosting(tenant,folder.id,intent);
      if(!mounted.current)return;
      if(!result.ok || result.value.preview.basis.importVersion!==mapping?.latestImportVersion){setError(explain(result.ok?409:result.status));return;}
      setPreview(result.value.preview);setConfirmation({intent,hash:result.value.hash,command:crypto.randomUUID()});
    } finally {pending.current=false;if(mounted.current)setBusy(false);}
  }
  async function apply() {
    if (!confirmation || !preview || !writable || history===null || pending.current) return;
    pending.current=true;setBusy(true);
    try {
      const result=await confirmPosting(tenant,folder.id,confirmation.command,confirmation.intent,confirmation.hash);
      if(!mounted.current)return;
      const intent=confirmation.intent;
      const proven=result.ok && result.value.commandId===confirmation.command && result.value.previewHash===confirmation.hash &&
        result.value.importVersion===preview.basis.importVersion && result.value.journalRevision===preview.basis.journalRevision+1 &&
        result.value.intent.draftId===intent.draftId && result.value.intent.draftRevision===intent.draftRevision &&
        result.value.intent.originalId===intent.originalId && result.value.intent.reason===intent.reason && result.value.intent.date===intent.date;
      setConfirmation(null);setPreview(null);setDraft(null);setPosted(null);
      await load();
      if(!mounted.current)return;
      if(proven) setNotice(intent.originalId?"Contrepassation enregistrée.":"Écriture appliquée.");
      else setError(explain(result.ok?502:result.status));
      await onChanged?.();
    } finally {pending.current=false;if(mounted.current)setBusy(false);}
  }
  async function finish() {
    if (!preparation || !history || !writable || pending.current || preparation.basis.importVersion!==mapping?.latestImportVersion) return;
    pending.current=true;setBusy(true);
    const commandId=crypto.randomUUID();
    const none=!history.some(p=>p.importVersion===preparation.basis.importVersion);
    try {
      const result=await declarePreparation(tenant,folder.id,commandId,preparation.basis.hash,none,preparationReason);
      if(!mounted.current)return;
      await load();
      if(!mounted.current)return;
      if(result.ok && result.value.commandId===commandId && result.value.basisHash===preparation.basis.hash && result.value.noEntries===none)
        setNotice("Déclaration de préparation enregistrée.");
      else setError(explain(result.ok?502:result.status));
      await onChanged?.();
    } finally {pending.current=false;if(mounted.current)setBusy(false);}
  }
  async function discard() {
    if (!draft || !preparation || pending.current || !writable || !reason.trim() || dirty) return;
    const commandId=crypto.randomUUID();
    pending.current=true;setBusy(true);
    try {
      const result=await discardDraft(tenant,folder.id,draft,commandId,reason.trim());
      if (!mounted.current) return;
      setConfirmation(null);setPreview(null);
      await load();
      if(!mounted.current)return;
      if(result.ok && result.value.commandId===commandId && result.value.draftId===draft.draftId && result.value.revision===draft.revision)
        setNotice("Brouillon écarté. Son historique est conservé.");
      else setError(explain(result.ok?502:result.status));
      await onChanged?.();
    } finally {pending.current=false;if(mounted.current)setBusy(false);}
  }
  const dispositionOf=(d:JournalDraft)=>preparation?.dispositions.find(r=>r.draftId===d.draftId && r.revision===d.revision);
  const totals = draft && journalTotals(draft.lines);
  const stale = !!draft && draft.importVersion !== mapping?.latestImportVersion;
  const postedDrafts = new Set(history?.map(p=>p.intent.draftId));
  const reversed = new Set(history?.map(p=>p.intent.originalId));
  const statusOf=(p:PostedAdjustment)=>p.kind==="REVERSAL"?"Contrepassation":reversed.has(p.id)?"Contrepassée":"Appliquée";
  const titleOf=(p:PostedAdjustment)=>items?.find(d=>d.draftId===p.intent.draftId)?.description ?? "Écriture";
  const accounts = new Set(mapping?.lines.map(line => line.accountCode));
  for (const entry of [...(items ?? []), ...(history ?? [])]) {
    for (const line of entry.lines) accounts.add(line.accountCode);
  }
  if (requestedAccount) accounts.add(requestedAccount);
  return <div className="grid gap-3"><h2 className="text-xl font-semibold">Journal de bouclement</h2>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error} <button type="button" disabled={busy} onClick={() => void load()}>Relire le journal</button></p>}
    {items === null && !error && active && <p role="status">Chargement du journal…</p>}
    {items && <><div className="flex flex-wrap gap-3">
      <label>Rechercher une écriture <input type="search" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
      {history && <label>Statut de l’écriture <select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
        <option value="">Tous les statuts</option>{["Brouillon","Écarté","Appliquée","Contrepassée","Contrepassation"].map(x=><option key={x}>{x}</option>)}</select></label>}
      <label>Filtrer par compte <select value={accountFilter} onChange={e=>setAccountFilter(e.target.value)}>
        <option value="">Tous les comptes</option>{Array.from(accounts).sort().map(c=>
          <option value={c} key={c}>{c}</option>)}</select></label>
      {writable && mapping?.latestImportVersion && <Button type="button" disabled={busy} onClick={()=>select({
        draftId:crypto.randomUUID(),revision:0,importVersion:mapping.latestImportVersion!,date:folder.periodEndOn,
        description:"",lines:[blankLine(),blankLine()]
      })}>Nouvelle écriture</Button>}</div>
      {items.length === 0 && !history?.length ? <p>Aucun brouillon enregistré.</p> : <div className="overflow-x-auto"><table className="workspace-table"><thead><tr><th>Date</th><th>Libellé</th><th>Débit</th><th>Crédit</th><th>Statut</th></tr></thead>
      <tbody>{items.filter(d=>!postedDrafts.has(d.draftId) && (!statusFilter || statusFilter===(dispositionOf(d)?"Écarté":"Brouillon")) && d.description.toLocaleLowerCase("fr").includes(filter.toLocaleLowerCase("fr")) &&
        (!accountFilter || d.lines.some(l=>l.accountCode===accountFilter))).map(d=>{
        const sums=journalTotals(d.lines);
        return <tr key={d.draftId}><td>{d.date}</td><td><button type="button" disabled={busy} onClick={()=>select(d)}>{d.description || "Sans libellé"}</button></td>
        <td className="amount">{unit(d.importVersion)} {sums?.debit ?? "Indisponible"}</td><td className="amount">{unit(d.importVersion)} {sums?.credit ?? "Indisponible"}</td><td>{dispositionOf(d)?"Écarté":"Brouillon"} · v{d.revision}</td>
      </tr>;})}{history?.filter(p=>(!statusFilter || statusOf(p)===statusFilter) && (!accountFilter || p.lines.some(l=>l.accountCode===accountFilter)) &&
        titleOf(p).toLocaleLowerCase("fr").includes(filter.toLocaleLowerCase("fr"))).slice().reverse().map(p=>{
        const sums=journalTotals(p.lines);
        return <tr key={p.id}><td>{p.intent.date}</td><td><button type="button" disabled={busy} onClick={()=>{if(select(null)){setPosted(p);setReason("");}}}>{titleOf(p)}</button></td>
          <td className="amount">{unit(p.importVersion)} {sums?.debit}</td><td className="amount">{unit(p.importVersion)} {sums?.credit}</td><td>{statusOf(p)} · balance v{p.importVersion}</td></tr>;
      })}</tbody></table></div>}
    </>}
    {draft && <section className="rounded-lg border p-3"><h3>Brouillon · balance v{draft.importVersion}</h3>
      {stale && <p role="status">Ce brouillon appartient à une ancienne balance. Ses montants sont conservés.</p>}
      <fieldset disabled={busy || !writable || stale} className="grid gap-3">
      <label>Date <input type="date" value={draft.date} min={folder.periodStartOn} max={folder.periodEndOn} onChange={e=>edit({...draft,date:e.target.value})}/></label>
      <label>Libellé <input value={draft.description} maxLength={500} onChange={e=>edit({...draft,description:e.target.value})}/></label>
      {draft.lines.map((l,i)=><div key={i} className="flex flex-wrap gap-2">
        <label>Compte {i+1} <select value={l.accountCode} onChange={e=>edit({...draft,lines:draft.lines.map((v,j)=>j===i?{...v,accountCode:e.target.value}:v)})}>
          <option value="">Choisir</option>{mapping?.lines.map(a=><option key={a.accountCode} value={a.accountCode}>{a.accountCode} {a.accountLabel}</option>)}</select></label>
        {(["debit","credit"] as const).map(key=><label key={key}>{key==="debit"?"Débit":"Crédit"} {i+1} <input inputMode="decimal" value={l[key]}
          aria-invalid={!decimal.test(l[key])}
          onChange={e=>edit({...draft,lines:draft.lines.map((v,j)=>j===i?{...v,[key]:e.target.value}:v)})}/>
          {!decimal.test(l[key]) && <span>Saisissez un montant positif ou zéro, avec un point décimal.</span>}</label>)}
      </div>)}
      {totals && <p role="status">Débit {unit(draft.importVersion)} {totals.debit} · Crédit {unit(draft.importVersion)} {totals.credit} · Écart {unit(draft.importVersion)} {totals.difference}
        {!totals.balanced && " · Équilibrez l’écriture avant son application."}</p>}
      <button type="button" onClick={()=>edit({...draft,lines:[...draft.lines,blankLine()]})}>Ajouter une ligne</button>
      <Button type="button" disabled={!dirty || !items || draft.lines.some(l=>!l.accountCode || !/^\d+(\.\d+)?$/.test(l.debit) || !/^\d+(\.\d+)?$/.test(l.credit))} onClick={()=>void save()}>Enregistrer le brouillon</Button>
      </fieldset>
      <div className="flex gap-3"><button type="button" disabled={busy || dirty || stale || !draft.revision} onClick={()=>void inspect()}>Aperçu des soldes</button>
        <button type="button" disabled={busy} onClick={()=>select(null)}>Fermer</button></div>
      <p role="status">{busy?"En cours…":dirty?"Modifications non enregistrées":draft.revision ? "Brouillon enregistré · v"+draft.revision : "Nouveau brouillon"}</p>
      {draft.replacementFor && <p>Remplacement lié à la contrepassation {draft.replacementFor}.</p>}
      {dispositionOf(draft) && <p>Écarté · {dispositionOf(draft)?.reason}. Une modification enregistrée ouvre une nouvelle révision.</p>}
      {history && writable && !dirty && !stale && !dispositionOf(draft) && draft.revision>0 && <details><summary>Écarter ce brouillon</summary><label>Motif du classement <input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label><button type="button" disabled={busy || !reason.trim()} onClick={()=>void discard()}>Confirmer le classement</button></details>}
      {history && writable && !dirty && !stale && !dispositionOf(draft) && draft.revision>0 && <button type="button" disabled={busy} onClick={()=>void getConfirmation({
        draftId:draft.draftId,draftRevision:draft.revision,originalId:null,date:draft.date,reason:""
      })}>Préparer l’application</button>}
    </section>}
    {posted && <section className="grid gap-2 rounded border p-3"><h3>{titleOf(posted)} · {statusOf(posted)}</h3>
      {activityEnabled && <ClosingActivityPanel key={posted.id} tenant={tenant} folder={folder.id} object={{kind:"ADJUSTMENT_JOURNAL",id:posted.id}}/>}
      <p>Balance v{posted.importVersion} · journal r{posted.journalRevision} · {posted.savedAt} · auteur {posted.authorId}</p>
      <ul>{posted.lines.map((l,i)=><li key={i}>{l.accountCode} · débit {unit(posted.importVersion)} {l.debit} · crédit {unit(posted.importVersion)} {l.credit}</li>)}</ul>
      {posted.kind==="REVERSAL" && (()=>{const replacement=items?.find(d=>d.replacementFor===posted.id);
        if (replacement) {const applied=history?.find(p=>p.kind==="APPLY" && p.intent.draftId===replacement.draftId);
          return <button type="button" onClick={()=>{if(applied){setPosted(applied);setPreview(null);setConfirmation(null);}else select(replacement);}}>
            Ouvrir le remplacement · {applied?"Appliqué":"Brouillon"}</button>;}
        return writable && posted.importVersion===mapping?.latestImportVersion && <button type="button" onClick={()=>select({
          draftId:crypto.randomUUID(),revision:0,importVersion:posted.importVersion,date:posted.intent.date,replacementFor:posted.id,
          description:"Remplacement · "+titleOf(posted),lines:posted.lines.map(l=>({...l,debit:l.credit,credit:l.debit}))
        })}>Préparer un remplacement</button>;})()}
      {posted.intent.reason && <p>Motif de correction · {posted.intent.reason}</p>}
      {posted.intent.originalId && <button type="button" onClick={()=>setPosted(history?.find(p=>p.id===posted.intent.originalId)??null)}>Consulter l’original</button>}
      {history?.some(p=>p.intent.originalId===posted.id) && <button type="button" onClick={()=>setPosted(history.find(p=>p.intent.originalId===posted.id)??null)}>Consulter la contrepassation</button>}
      {writable && posted.kind==="APPLY" && !reversed.has(posted.id) && posted.importVersion===mapping?.latestImportVersion && <fieldset disabled={busy}>
        <label>Date de contrepassation <input type="date" value={correctionDate} onChange={e=>{setCorrectionDate(e.target.value);setConfirmation(null);setPreview(null);}}/></label>
        <label>Motif de correction <input maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);setConfirmation(null);setPreview(null);}}/></label>
        <button type="button" disabled={!reason.trim()} onClick={()=>void getConfirmation({...posted.intent,originalId:posted.id,date:correctionDate,reason:reason.trim()})}>Simuler la contrepassation</button></fieldset>}
    </section>}
      {preview && !stale && <table className="workspace-table"><caption>Simulation {currency} · balance v{preview.basis.importVersion} · journal r{preview.basis.journalRevision}</caption><thead><tr><th>Compte</th><th>Actuel</th><th>Variation</th><th>Prévu</th></tr></thead>
        <tbody>{preview.impacts.map(x=><tr key={x.accountCode}><td>{x.accountCode}</td><td>{x.current}</td><td>{x.movement}</td><td>{x.projected}</td></tr>)}</tbody></table>}
    {confirmation && <Button type="button" disabled={busy || !writable} onClick={()=>void apply()}>{confirmation.intent.originalId?"Confirmer la contrepassation":"Appliquer cette écriture"}</Button>}
    {preparation && history && <section className="grid gap-2 rounded border p-3"><h3>Préparation de l’exercice</h3>
      <p>{preparation.last?.basisHash===preparation.basis.hash?"Bouclement préparé":preparation.last?"Préparation à revoir":"En attente de déclaration"}</p>
      {preparation.last && <p>Dernière déclaration · {preparation.last.savedAt} · {preparation.last.authorId}</p>}
      {preparation.basis.openDrafts.length>0 && <><p>{preparation.basis.openDrafts.length} brouillon(s) à traiter.</p>
        <label>Traitement des brouillons ouverts <input value={preparationReason} onChange={e=>setPreparationReason(e.target.value)} maxLength={500}/></label></>}
      {writable && preparation.last?.basisHash!==preparation.basis.hash && <Button type="button"
        disabled={busy || dirty || (preparation.basis.openDrafts.length>0 && (!preparationReason.trim() || !history.some(p=>p.importVersion===preparation.basis.importVersion)))} onClick={()=>void finish()}>
        {history.some(p=>p.importVersion===preparation.basis.importVersion)?"Bouclement préparé":"Aucune écriture nécessaire"}</Button>}</section>}
  </div>;
}
