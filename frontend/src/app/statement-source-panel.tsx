import {getReadableDocumentId} from "./workpapers-panel/model";
import {accountJournalAmounts,type PostedAdjustment} from "../lib/api/adjustment-journal";
import type {ManualMappingProjection} from "../lib/api/manual-mapping";
import {signedAccountBalance} from "./manual-mapping-workspace";
import type {ActiveTenant} from "../lib/api/me";
import {treePreference} from "../lib/api/workspace-preferences";
import {reorderStatement} from "../lib/api/statement-presentation-order";
import type {StatementComparison} from "../lib/api/financial-statements-structured";
import { useEffect,useRef,useState } from "react";
import type { ClosingWorkpapersReadModel } from "../lib/api/workpapers";

type Breakdown = {code:string; label:string; total:string; breakdownType:string};
type Group = {code:string; label:string; total:string; breakdowns:ReadonlyArray<Breakdown>};
export type SourceNavigation = {
  mapping?:ManualMappingProjection|null;postings?:PostedAdjustment[]|null;currency?:string|null;
  workpapers:ClosingWorkpapersReadModel|null;
  onAccount?:(code:string)=>void;onJournal?:(code:string,id?:string)=>void;
  onOpenAnchor:(code:string,document?:string)=>void;
  preferencesTenant?:ActiveTenant;orderTenant?:ActiveTenant;onOrdered?:()=>void;
};

export function formatFinancialAmount(value: string,currency:string|null=null) {
  const decimal = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!decimal) return value;
  const significant = (decimal[3] ?? "").replace(/0+$/, "");
  let precision=2;
  if(currency && /^[A-Z]{3}$/.test(currency)) precision=new Intl.NumberFormat("fr-CH",{style:"currency",currency}).resolvedOptions().maximumFractionDigits??2;
  const fraction=significant.padEnd(precision,"0");
  const whole=decimal[2].replace(/^0+(?=\d)/,"").replace(/\B(?=(\d{3})+(?!\d))/g," ");
  return (currency?currency+" ":"") + (decimal[1] && /[1-9]/.test(whole+fraction)?"-":"") + whole + (fraction?"."+fraction:"");
}

export function StatementSourcePanel({groups, sources, version, folder,view="balance",taxonomy=0,revisions,comparison}: {
  view?:"balance"|"income";taxonomy?:number;revisions?:Record<string,number>;comparison?:StatementComparison;
  groups:ReadonlyArray<Group>; sources?:SourceNavigation; version:number|null; folder:string;
}) {
  const [open,setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [selected,setSelected] = useState<{group:string; code:string}|null>(null);
  const [prefRevision,setRevision]=useState<number|null>(null),[saving,setSaving]=useState(false),[message,setMessage]=useState("");
  const [showOrigin,origins]=useState(false),[drag,hold]=useState<{group:string;code:string}|null>(null);
  const [orderMode,setOrderMode]=useState(false);
  const epoch=useRef(0),inFlight=useRef(false);
  const tenant=sources?.preferencesTenant, codes=groups.map(g=>g.code).join(",");
  useEffect(()=>{
    const n=++epoch.current;setRevision(null);setSelected(null);setSaving(false);inFlight.current=false;
    if(tenant)void treePreference(tenant,folder,view).then(pref=>{
      if(n!==epoch.current)return;
      const possible=codes.split(",");
      setOpen(new Set((pref?.branches??possible).filter(c=>possible.includes(c))));
      setRevision(pref?.revision??null);
    });
    else setOpen(new Set());
    return ()=>{epoch.current++;};
  },[folder,tenant,view,codes]);
  async function persist(next:Set<string>) {
    if(inFlight.current)return;
    setOpen(next);
    if(!tenant || prefRevision===null)return;
    const n=epoch.current;inFlight.current=true;setSaving(true);
    const result=await treePreference(tenant,folder,view,{revision:prefRevision,branches:[...next]});
    if(n!==epoch.current)return;
    if(!result){const fresh=await treePreference(tenant,folder,view);if(n!==epoch.current)return;
      setRevision(fresh?.revision??null);setOpen(new Set((fresh?.branches??codes.split(",")).filter(c=>codes.split(",").includes(c))));setMessage("Affichage enregistré indisponible. Préférence relue.");}
    else setRevision(result.revision);
    inFlight.current=false;setSaving(false);
  }
  async function move(group:Group,from:number,to:number) {
    if(!sources?.orderTenant || !taxonomy || !version || inFlight.current || from<0 || to<0 || to>=group.breakdowns.length || from===to)return;
    const ordered=group.breakdowns.map(b=>b.code);const [moved]=ordered.splice(from,1);ordered.splice(to,0,moved);
    const n=epoch.current;inFlight.current=true;setSaving(true);
    const ok=await reorderStatement(sources.orderTenant,folder,{importVersion:version,taxonomyVersion:taxonomy,parent:group.code,expectedRevision:revisions?.[group.code]??0,codes:ordered});
    if(n===epoch.current){setMessage(ok?"Ordre de présentation enregistré.":"Ordre non confirmé. Relisez la présentation.");setSaving(false);inFlight.current=false;sources.onOrdered?.();}
  }
  const money=(v:string)=>formatFinancialAmount(v,comparison?.current.currency??null);
  function detail(code:string) {
    const line=comparison?.amounts[code];
    if(!line)return null;
    return <span className="text-sm"> · N−1 {line.prior!=null?money(line.prior):"indisponible"}
      {showOrigin && <> · Importé {money(line.imported)} · Ajustements {money(line.adjustment)}</>}</span>;
  }
  const workpapers = sources?.workpapers;
  const current = workpapers?.closingFolderId === folder && workpapers.latestImportVersion === version ? workpapers : null;
  const item = current?.items.find(anchor => anchor.isCurrentStructure && anchor.anchorCode === selected?.code &&
    anchor.summaryBucketCode === selected.group);
  return <section className="grid gap-2">
    {comparison && <div><p>N ajusté · {comparison.current.period.start} – {comparison.current.period.end} · {comparison.current.currency??"Devise non renseignée"} · import v{comparison.current.importVersion}</p>
      <p>{comparison.reason??("N−1 · "+comparison.prior?.period.start+" – "+comparison.prior?.period.end+" · balance v"+comparison.prior?.importVersion)}</p>
      <button type="button" aria-expanded={showOrigin} onClick={()=>origins(!showOrigin)}>Détail du bouclement</button></div>}
    {taxonomy>0 && <p className="text-sm">Référentiel v{taxonomy} · rubriques définies par le référentiel. L’ordre de présentation se règle par dossier. Pour modifier l’affectation d’un compte, ouvrez Mapping.</p>}
    <button type="button" disabled={saving} className="justify-self-start" onClick={()=>{void persist(new Set());setSelected(null);}}>Tout replier</button>
    {sources?.orderTenant && groups.some(g=>g.breakdowns.length>1) && <button type="button" aria-pressed={orderMode} onClick={()=>setOrderMode(!orderMode)}>Réordonner la présentation</button>}
    {message && <p role="status">{message}</p>}
    <ul className="grid gap-1">{groups.map(group=><li key={group.code}>
      <button type="button" disabled={saving} aria-expanded={open.has(group.code)} className="flex w-full items-center justify-between gap-3 rounded border px-3 py-2"
        onClick={()=>{const next=new Set(open); if (!next.delete(group.code)) next.add(group.code);
          else if (selected?.group === group.code) setSelected(null); void persist(next);}}>
        <span>{group.label}</span><span className="tabular-nums">{money(group.total)}{detail(group.code)}</span>
      </button>
      <div hidden={!open.has(group.code)} className="pl-4">{group.breakdowns.length ? <ul>
        {group.breakdowns.map((line,index)=><li key={line.code} draggable={orderMode} onDragStart={()=>hold({group:group.code,code:line.code})}
          onDragOver={e=>{if(orderMode && drag?.group===group.code)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(orderMode && drag?.group===group.code)void move(group,group.breakdowns.findIndex(b=>b.code===drag.code),index);hold(null);}}>
          {orderMode && <><button type="button" disabled={saving || index===0} onClick={()=>void move(group,index,index-1)}>Monter {line.label}</button>
            <button type="button" disabled={saving || index===group.breakdowns.length-1} onClick={()=>void move(group,index,index+1)}>Descendre {line.label}</button></>}<button type="button" className="flex w-full justify-between gap-3 px-3 py-2"
          aria-pressed={selected?.group===group.code && selected.code===line.code} onClick={()=>setSelected({group:group.code,code:line.code})}>
          <span>{line.label}</span><span className="tabular-nums">{money(line.total)}{detail(group.code+"/"+line.code)}</span></button></li>)}</ul> :
        <p>Aucun detail disponible pour ce groupe.</p>}</div>
      <span className="sr-only">total groupe : {group.total}</span>
      {group.breakdowns.map(line=><span className="sr-only" key={line.code}>{line.label} : {line.total}</span>)}
    </li>)}</ul>
    {selected && <aside aria-label="Sources du poste" className="rounded border p-3"><h5>Sources du poste {selected.code}</h5>
      {item ? <><p>{item.anchorLabel} · balance v{version}</p>
        <p>Comptes contributeurs · {item.accountCodes?.length ? item.accountCodes.join(", ") : "Indisponibles"}</p>
        {item.accountCodes?.map(code=>{const line=sources?.mapping?.latestImportVersion===version?sources.mapping.lines.find(row=>row.accountCode===code):undefined;const amounts=line?accountJournalAmounts(line,version,sources?.postings??null):null;return <div key={code}>{line && <span>Importé {signedAccountBalance(line.debit,line.credit,sources?.currency)} · Ajusté {amounts?formatFinancialAmount(amounts.adjusted,sources?.currency):"indisponible"} · </span>}{sources?.onAccount && <button type="button" onClick={()=>sources.onAccount?.(code)}>Compte {code}</button>} {sources?.onJournal && <button type="button" onClick={()=>sources.onJournal?.(code)}>Écritures du compte {code}</button>}</div>;})}
        {item.documents.map((doc,index)=>{const id=getReadableDocumentId(doc);return id && <button type="button" key={id+index} onClick={()=>sources?.onOpenAnchor(item.anchorCode,id)}>Pièce · {doc.fileName}</button>;})}
        {sources?.onJournal && sources.postings?.filter(post=>post.importVersion===version && post.lines.some(l=>item.accountCodes?.includes(l.accountCode))).map(post=>
          <button type="button" key={post.id} onClick={()=>sources.onJournal?.(post.lines.find(l=>item.accountCodes?.includes(l.accountCode))!.accountCode,post.id)}>Mouvement du {post.intent.date} · journal r{post.journalRevision}</button>)}
        <button type="button" onClick={()=>sources?.onOpenAnchor(item.anchorCode)}>Ouvrir la justification et les pièces</button></> :
        <p>La source de ce poste est indisponible pour la version affichée.</p>}
      <button type="button" onClick={()=>setSelected(null)}>Fermer le détail du poste</button></aside>}
  </section>;
}
