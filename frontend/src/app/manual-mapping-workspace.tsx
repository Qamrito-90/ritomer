import {ClosingActivityPanel} from "./closing-activity-panel";
import {useUnsavedWork} from "./dossier-view-preferences";
import {accountJournalAmounts,type PostedAdjustment} from "../lib/api/adjustment-journal";
import type {ActiveTenant} from "../lib/api/me";
import {readFlags,saveFlag,type MappingReviewFlag} from "../lib/api/mapping-review-flags";
import { useEffect, useRef, useState } from "react";
import type { BatchMappingCommand, BatchMappingOutcome, ManualMappingProjection } from "../lib/api/manual-mapping";
import { Button } from "../components/ui/button";

export function signedAccountBalance(debit: string, credit: string,currency?:string|null) {
  if (![debit, credit].every(v => /^\d+(\.\d+)?$/.test(v))) return "Indisponible";
  const digits = Math.max(2, debit.split(".")[1]?.length ?? 0, credit.split(".")[1]?.length ?? 0);
  const integer = (v: string) => {
    const [whole, fraction = ""] = v.split(".");
    return BigInt(whole + fraction.padEnd(digits, "0"));
  };
  const amount = integer(debit) - integer(credit);
  const unsigned = (amount < 0n ? -amount : amount).toString().padStart(digits + 1, "0");
  return (currency?currency+" ":"") + (amount < 0n ? "-" : "") + unsigned.slice(0, -digits).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + "." + unsigned.slice(-digits);
}

export function ManualMappingWorkspace({ projection, disabled, selectedTargets, onChange, onSave, onDelete, onBatch, requested,focusRequest,papers,onJournal,currency,postings=null,flagTenant,activityTenant, onWorkpaper,onWorkpaperQueue, onSelectAccount, onAssistance, assistanceSlot }: {
  focusRequest?:string;postings?:PostedAdjustment[]|null;activityTenant?:ActiveTenant;flagTenant?: ActiveTenant;currency?:string|null;requested?:string;papers?:import("../lib/api/workpapers").ClosingWorkpapersReadModel;onJournal?:(code:string)=>void;
  assistanceSlot?: (host:HTMLDivElement|null) => void;
  onAssistance?: (code:string) => void;
  onSelectAccount?: (code:string|null) => void;
  onWorkpaperQueue?:(code?:string)=>void;onWorkpaper: (code:string) => void;
  onBatch: (command: BatchMappingCommand) => Promise<BatchMappingOutcome>;
  projection: ManualMappingProjection; disabled: boolean; selectedTargets: Record<string, string|undefined>;
  onChange: (code: string, target: string) => void; onSave: (code: string) => void; onDelete: (code: string) => void;
}) {
  const [account, setAccount] = useState<string | null>(null);
  useEffect(()=>{if(requested && projection.lines.some(l=>l.accountCode===requested))setAccount(requested);},[requested,projection]);
  const [needsNote,filterNotes]=useState(false);
  const justification=(code:string)=> papers && papers.latestImportVersion===projection.latestImportVersion ? papers.items.find(i=>i.isCurrentStructure && i.accountCodes?.includes(code)) : undefined;
  const [query, setQuery] = useState("");
  const [sort,setSort] = useState<"import"|"code"|"label">("import");
  const [browse,setBrowse] = useState(false);
  const [targetQuery, setTargetQuery] = useState("");
  const [filter, setFilter] = useState<"all"|"free"|"mapped"|"flagged">("all");
  const [selection, setSelection] = useState<Map<string,string|null>>(new Map());
  const [commonTarget, setCommonTarget] = useState("");
  const [reviewBatch, setReviewBatch] = useState(false);
  const [batchResult,setBatchResult] = useState<BatchMappingOutcome|null>(null);
  const sending = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const detailPane = useRef<HTMLElement>(null);
  useEffect(()=>{if(focusRequest && requested && requested===account)title.current?.focus();},[focusRequest,requested,account]);
  const [confirmRemoval, setConfirmRemoval] = useState<string|null>(null);
  const mappings = new Map(projection.mappings.map(m => [m.accountCode,m.targetCode]));
  useUnsavedWork(Object.entries(selectedTargets).some(([code, target]) => !!target && mappings.get(code) !== target));
  const targets = new Map(projection.targets.map(t => [t.code,t]));
  const [flags,setFlags]=useState<MappingReviewFlag[]|null>(null),[flagMessage,setFlagMessage]=useState(""),[reason,setReason]=useState("");
  const [flagRefresh,refreshFlags]=useState(0),[flagBusy,setFlagBusy]=useState(false);
  const flagPending=useRef(false),flagEpoch=useRef(0);
  useEffect(()=>{
    const n=++flagEpoch.current;setFlags(null);
    if(flagTenant)void readFlags(flagTenant,projection.closingFolderId).then(result=>{
      if(flagEpoch.current!==n)return;
      if(result?.importVersion===projection.latestImportVersion && result)setFlags(result.flags);
      else setFlagMessage("Signalements indisponibles.");
    });
    return ()=>{flagEpoch.current++;};
  },[flagTenant,projection.closingFolderId,projection.latestImportVersion,flagRefresh]);
  useEffect(()=>{setReason("");},[account]);
  const currentFlag=flags?.find(f=>f.accountCode===account);
  async function changeFlag() {
    if(!flagTenant || !account || !projection.latestImportVersion || !reason.trim() || !flags || disabled || flagPending.current)return;
    const n=flagEpoch.current;
    flagPending.current=true;setFlagBusy(true);
    const ok=await saveFlag(flagTenant,projection.closingFolderId,{commandId:crypto.randomUUID(),accountCode:account,
      expectedRevision:currentFlag?.revision??0,opened:!currentFlag?.opened,reason:reason.trim(),importVersion:projection.latestImportVersion});
    if(n!==flagEpoch.current)return;
    flagPending.current=false;setFlagBusy(false);setReason("");setFlagMessage(ok?"Signalement enregistré.":"Décision non confirmée. Relisez le signalement.");refreshFlags(v=>v+1);
  }
  function noteStatus(code:string){
    const item=justification(code);
    if(item?.decisionOnCurrentBasis===false)return "À revoir";
    if(!item?.workpaper)return "À documenter";
    return {REVIEWED:"Justification revue",READY_FOR_REVIEW:"Prête pour revue",DRAFT:"Brouillon",CHANGES_REQUESTED:"À reprendre"}[item.workpaper.status];
  }
  const rows = projection.lines.filter(l => (!needsNote || (mappings.has(l.accountCode) && (!justification(l.accountCode)?.workpaper || justification(l.accountCode)?.decisionOnCurrentBasis===false))) && (filter==="flagged"?flags?.some(f=>f.opened && f.accountCode===l.accountCode):
    filter === "all" || mappings.has(l.accountCode) === (filter === "mapped")) &&
    (l.accountCode + " " + l.accountLabel).toLocaleLowerCase("fr").includes(query.trim().toLocaleLowerCase("fr")));
  if (sort !== "import") rows.sort((a,b)=> (sort==="code" ? a.accountCode.localeCompare(b.accountCode,"fr",{numeric:true}) :
    a.accountLabel.localeCompare(b.accountLabel,"fr")) || a.accountCode.localeCompare(b.accountCode,"fr"));
  const line = projection.lines.find(l => l.accountCode === account);
  const current = line ? mappings.get(line.accountCode) : undefined;
  const amounts=line?accountJournalAmounts(line,projection.latestImportVersion,postings):null;
  const selected = line ? selectedTargets[line.accountCode] ?? "" : "";
  const options = projection.targets.filter(t => t.selectable && (t.code === selected ||
    [t.code,t.label,t.sectionCode,t.summaryBucketCode].join(" ").toLocaleLowerCase("fr").includes(targetQuery.toLocaleLowerCase("fr"))));
  function toggleAccount(code: string) {
    if (disabled || sending.current || reviewBatch) return;
    const copy = new Map(selection);
    if (!copy.delete(code)) copy.set(code,mappings.get(code) ?? null);
    setSelection(copy); setBatchResult(null);
  }
  async function submitBatch() {
    if (disabled || sending.current || !reviewBatch || !selection.size || !projection.latestImportVersion || !projection.taxonomyVersion) return;
    sending.current = true;
    try {
      const outcome = await onBatch({importVersion:projection.latestImportVersion,taxonomyVersion:projection.taxonomyVersion,
        targetCode:commonTarget,accounts:[...selection].map(([accountCode,expectedTarget])=>({accountCode,expectedTarget}))});
      setBatchResult(outcome); setSelection(new Map()); setCommonTarget(""); setReviewBatch(false);
    } finally { sending.current = false; }
  }
  function close() {
    setAccount(null); setExpanded(false); setBrowse(false); setTargetQuery("");
    restoreFocus.current = true;
  }
  useEffect(() => { onSelectAccount?.(account); }, [account,onSelectAccount]);
  useEffect(() => {
    if (account) title.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      (opener.current?.isConnected ? opener.current : search.current)?.focus();
    }
  }, [account]);
  useEffect(() => {
    const pane = detailPane.current;
    if (!pane) return;
    function onKey(event: KeyboardEvent) { if (event.key === "Escape") { event.preventDefault(); close(); } }
    pane.addEventListener("keydown", onKey);
    return () => pane.removeEventListener("keydown", onKey);
  }, [line]);
  if (!projection.lines.length) return <p>aucune ligne a mapper</p>;
  return <section aria-labelledby="manual-mapping-table-title" className="grid min-w-0 gap-3">
    <h4 id="manual-mapping-table-title">Revue des affectations</h4>
    {papers && <button type="button" aria-pressed={needsNote} onClick={()=>onWorkpaperQueue?onWorkpaperQueue(account??undefined):filterNotes(!needsNote)}>À justifier</button>}
    {flags && <button type="button" aria-pressed={filter==="flagged"} onClick={()=>setFilter(filter==="flagged"?"all":"flagged")}>À examiner ({flags.filter(f=>f.opened).length})</button>}
    {flagMessage && <p role="status">{flagMessage}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <label>Rechercher un compte <input ref={search} type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <label>Trier les comptes <select value={sort} onChange={e=>setSort(e.target.value as typeof sort)}>
        <option value="import">Ordre de la balance</option><option value="code">Code du compte</option><option value="label">Libellé</option></select></label>
      {([["all","Tous",projection.summary.total],["free","À affecter",projection.summary.unmapped],["mapped","Affectés",projection.summary.mapped]] as const).map(([id,label,count]) =>
        <button type="button" key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label} ({count})</button>)}
    </div>
    {selection.size > 0 && <fieldset disabled={disabled || sending.current} className="grid gap-2 rounded-lg border p-3">
      <legend>{selection.size} compte(s) sélectionné(s) dans ce dossier · Balance v{projection.latestImportVersion}</legend>
      <label>Rubrique commune <select disabled={reviewBatch} value={commonTarget} onChange={e=>setCommonTarget(e.target.value)}>
        <option value="">Choisir la rubrique</option>{projection.targets.filter(t=>t.selectable).map(t=><option key={t.code} value={t.code}>{t.label} · {t.code}</option>)}</select></label>
      {reviewBatch ? <><ul>{[...selection].map(([code,before])=><li key={code}>{code} · {before ?? "Aucune affectation"} → {commonTarget}</li>)}</ul>
        <Button type="button" onClick={()=>void submitBatch()}>Appliquer à ces comptes</Button>
        <button type="button" onClick={()=>setReviewBatch(false)}>Modifier la sélection</button></> :
        <Button type="button" disabled={!commonTarget} onClick={()=>setReviewBatch(true)}>Vérifier la sélection</Button>}
      <button type="button" onClick={()=>{setSelection(new Map());setCommonTarget("");setReviewBatch(false);}}>Annuler la sélection</button>
    </fieldset>}
    {batchResult && <div role="status">{batchResult.kind === "applied" ? <><strong>Résultat de l’affectation collective</strong>
      <ul>{batchResult.rows.map(r=><li key={r.mapping.accountCode}>{r.mapping.accountCode} · {r.mapping.targetCode} · {{CREATED:"Affecté",UPDATED:"Remplacé",NOOP:"Inchangé"}[r.outcome]}</li>)}</ul></> :
      batchResult.kind === "conflict" ? "Aucune ligne appliquée. Conflit de base ou d’affectation " + batchResult.accounts.join(", ") :
      batchResult.kind === "refused" ? "Lot refusé. Aucune ligne appliquée." : "Résultat non confirmé. Vérifiez les affectations avant une nouvelle sélection."}</div>}
    <div className="mapping-workspace" data-detail={!!line} data-expanded={expanded}>
      <div className="mapping-list min-w-0 overflow-x-auto">
        <table className="workspace-table" aria-label="Table de revue du mapping manuel"><thead><tr>
          <th>Compte</th><th className="amount">Solde importé N</th><th>Rubrique</th><th>Statut</th></tr></thead>
          <tbody>{rows.map(l => {
            const target = mappings.get(l.accountCode);
            return <tr key={l.accountCode} aria-label={`ligne mapping ${l.accountCode}`} data-selected={account === l.accountCode}
              onClick={e=>{
                if ((e.target as HTMLElement).closest("input,button,label")) return;
                opener.current=e.currentTarget.querySelector("button.account-key");
                setTargetQuery("");setBrowse(false);setAccount(l.accountCode);
              }}>
              <td>{projection.taxonomyVersion && !disabled && <input type="checkbox" aria-label={`Sélectionner le compte ${l.accountCode}`} checked={selection.has(l.accountCode)} disabled={reviewBatch || (selection.size >= 500 && !selection.has(l.accountCode))} onChange={()=>toggleAccount(l.accountCode)}/>}
                <button type="button" onClick={e => { opener.current=e.currentTarget; setTargetQuery(""); setAccount(l.accountCode); }} aria-label={`Ouvrir le compte ${l.accountCode}`} className="account-key"><strong>{l.accountCode}</strong> <span>{l.accountLabel}</span></button></td>
              <td className="amount">{signedAccountBalance(l.debit,l.credit,currency)}</td>
              <td>{target ? targets.get(target)?.label ?? target : "Aucune affectation"}</td>
              <td>{target ? "Affecté" : "À affecter"}{papers && <small className="block">{noteStatus(l.accountCode)}</small>}</td></tr>;
          })}</tbody>
        </table>{!rows.length && <p>Aucun compte ne correspond aux critères.</p>}
      </div>
      {line && <aside className="account-detail" aria-label={`Détail du compte ${line.accountCode}`}
        ref={detailPane}>
        <div className="flex flex-wrap justify-between gap-2"><button type="button" onClick={close}>Retour au tableau</button>
          <button type="button" aria-pressed={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?"Réduire":"Agrandir"}</button></div>
        <h4 ref={title} tabIndex={-1}>{line.accountCode} · {line.accountLabel}</h4>
        <p>Débit {line.debit} · Crédit {line.credit} · {signedAccountBalance(line.debit,line.credit,currency)}</p>
        <p>Ajustements appliqués · {amounts?(currency?currency+" ":"")+amounts.adjustment:"Indisponibles"} · Solde ajusté N · {amounts?(currency?currency+" ":"")+amounts.adjusted:"Indisponible"}</p>
        {flags && <section aria-label="Signalement du compte">{currentFlag && <p>{currentFlag.opened?"À examiner":"Signalement résolu"} · {currentFlag.reason}</p>}
          {!disabled && <><label>Motif du signalement ou de sa résolution<input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
            <button type="button" disabled={flagBusy || !reason.trim()} onClick={()=>void changeFlag()}>{currentFlag?.opened?"Résoudre le signalement":"Marquer à examiner"}</button></>}</section>}
        <div><p>Affectation actuelle</p><strong>{current ? targets.get(current)?.label ?? current : "Aucune affectation"}</strong>
          {current && <span> {current}</span>}</div>
        <label>Rechercher une rubrique<input type="search" value={targetQuery} onChange={e=>setTargetQuery(e.target.value)}/></label>
        <div><p>Nouvelle affectation</p><label>Cible<select value={selected} disabled={disabled} onChange={e=>onChange(line.accountCode,e.target.value)}>
          <option value="">Choisir une rubrique</option>
          {options.map(t=><option key={t.code} value={t.code}>{[t.code,t.label,t.summaryBucketCode,t.sectionCode].filter(Boolean).join(" · ")}</option>)}
        </select></label><span>{selected ? targets.get(selected)?.label ?? selected : "Aucune nouvelle cible"}</span></div>
        <button type="button" aria-expanded={browse} onClick={()=>{setBrowse(!browse);setExpanded(!browse);}}>Parcourir l’arbre des rubriques</button>
        {browse && <section aria-label="Référentiel du dossier"><h5>Rubriques admissibles</h5>
          {Array.from(new Set(projection.targets.map(t=>t.summaryBucketCode ?? ""))).map(bucket=>{
            const members=projection.targets.filter(t=>(t.summaryBucketCode ?? "")===bucket);
            return <details key={bucket}><summary>{targets.get(bucket)?.label ?? (bucket || "Référentiel")}</summary>
              {Array.from(new Set(members.map(t=>t.sectionCode ?? ""))).map(section=><div key={section} className="pl-3">
                <p>{targets.get(section)?.label ?? section}</p><ul>{members.filter(t=>t.selectable && (t.sectionCode ?? "")===section).map(t=>
                  <li key={t.code}><button type="button" disabled={disabled} onClick={()=>{onChange(line.accountCode,t.code);setBrowse(false);}}>
                    {t.label} · {t.code}</button></li>)}</ul></div>)}</details>;
          })}
        </section>}
        {activityTenant && projection.mappings.filter(row=>row.accountCode===line.accountCode && row.id).map(row=>
          <ClosingActivityPanel key={row.id} tenant={activityTenant} folder={projection.closingFolderId} object={{kind:"MANUAL_MAPPING",id:row.id!}}/>)}
        {current && current === selected ? <p>Aucun changement</p> :
          <Button type="button" disabled={disabled || !selected} onClick={()=>onSave(line.accountCode)}>{current?"Mettre à jour":"Affecter"}</Button>}
        {onAssistance && <button type="button" onClick={()=>onAssistance(line.accountCode)}>Assistance pour ce compte</button>}
        <div ref={assistanceSlot}/>
        {onJournal && <button type="button" onClick={()=>onJournal(line.accountCode)}>Écritures du compte {line.accountCode}</button>}
        {current && <button type="button" onClick={()=>onWorkpaper(line.accountCode)}>Préparer la justification</button>}
        {current && <><Button type="button" variant="outline" disabled={disabled} onClick={()=>setConfirmRemoval(line.accountCode)}>Retirer l'affectation</Button>
          {confirmRemoval===line.accountCode && <div role="group" aria-label="Confirmer le retrait"><p>Retirer l’affectation du compte {line.accountCode} à {targets.get(current)?.label ?? current} ? Son solde restera dans les comptes non affectés.</p>
            <button type="button" disabled={disabled} onClick={()=>{setConfirmRemoval(null);onDelete(line.accountCode);}}>Confirmer le retrait</button>
            <button type="button" onClick={()=>setConfirmRemoval(null)}>Conserver l’affectation</button></div>}
          <p className="text-sm">Le retrait remet le compte à affecter.</p></>}
      </aside>}
    </div>
  </section>;
}
