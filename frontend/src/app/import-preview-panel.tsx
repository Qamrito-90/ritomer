import { useRef, useState } from "react";
import type { ActiveTenant } from "../lib/api/me";
import { previewBalanceImport, type BalancePreview, type PreviewResult } from "../lib/api/import-balance";
import {listDrafts,postingHistory} from "../lib/api/adjustment-journal";
import type {ClosingWorkpapersReadModel} from "../lib/api/workpapers";
import type {ManualMappingProjection} from "../lib/api/manual-mapping";
import { Button } from "../components/ui/button";

const fields = ["accountCode", "accountLabel", "debit", "credit"] as const;
const labels = ["Compte", "Libellé", "Débit", "Crédit"];

function correction(message:string) {
  if(message.includes("globally balanced"))return "Équilibrez le total débit et le total crédit dans la source, puis vérifiez à nouveau.";
  if(message.includes("Duplicate accountCode"))return "Le code compte apparaît plusieurs fois. Regroupez ses lignes ou corrigez le code.";
  if(message.includes("greater than or equal to 0"))return "Utilisez un montant positif ou nul dans la colonne débit ou crédit.";
  if(message.includes("decimal number"))return "Saisissez un nombre décimal avec un point, sans séparateur de milliers.";
  if(message.includes("is required"))return "Renseignez ce champ dans la balance source.";
  if(message.includes("columns") || message.includes("header"))return "Associez les quatre colonnes compte, libellé, débit et crédit.";
  if(message.includes("empty") || message.includes("at least one data row"))return "Choisissez une balance contenant au moins une ligne de compte.";
  return message;
}

// Parse the selected delimiter without splitting quoted labels or embedded line breaks.
export function readBalanceRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closed = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === delimiter) {
      row.push(cell); cell = ""; closed = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); if (row.length !== 1 || cell !== "") rows.push(row);
      row = []; cell = ""; closed = false;
    } else if (c === '"' && !cell && !closed) quoted = true;
    else if (closed || c === '"') throw new Error("Guillemets invalides dans la source.");
    else cell += c;
  }
  if (quoted) throw new Error("Une valeur entre guillemets est incomplète.");
  if (row.length || cell || closed) { row.push(cell); rows.push(row); }
  return rows;
}

export function normalizeBalance(rows: string[][], columns: number[]) {
  if (rows.length < 2 || columns.length !== 4 || new Set(columns).size !== 4 || columns.some(i => i < 0 || i >= rows[0]!.length)) {
    throw new Error("Associez les quatre champs à des colonnes distinctes et fournissez au moins une ligne.");
  }
  const lines = rows.slice(1).map((r, i) => {
    if (r.length !== rows[0]!.length) throw new Error(`Ligne ${i + 2} : le nombre de colonnes diffère de l’en-tête.`);
    return columns.map(index => '"' + r[index]!.replace(/"/g, '""') + '"').join(",");
  });
  return [fields.join(","), ...lines].join("\r\n");
}

export function ImportPreviewPanel({ tenant, folderId, context, disabled, onConfirm, declareCurrency, papers, mapping, journal, reviewLabel, baseCurrency }: {
  tenant: ActiveTenant; folderId: string; context: string; disabled: boolean; declareCurrency?:boolean;
  papers?:ClosingWorkpapersReadModel; mapping?:ManualMappingProjection; journal?:boolean; reviewLabel?:string; baseCurrency?:{version:number;unit:string|null};
  onConfirm: (file: File, preview: BalancePreview) => Promise<void>;
}) {
  const [currency,setCurrency]=useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [columns, setColumns] = useState<number[]>([]);
  const [pasted, setPasted] = useState("");
  const [sourceName, setSourceName] = useState("balance.csv");
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [filter, setFilter] = useState("");
  const [priorJournal,setPriorJournal]=useState<{applied:number;drafts:number}|null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  function reset() {
    generation.current++;setPriorJournal(null); setResult(null); setFile(null); setMessage(""); setFilter(""); setChecking(false);
  }
  function parse(text: string, delimiter: string, name: string) {
    try {
      const parsed = readBalanceRows(text, delimiter);
      setRows(parsed); setSourceName(name);
      setColumns(fields.map((f, i) => {
        const match = parsed[0]?.findIndex(h => h.trim() === f) ?? -1;
        return match >= 0 ? match : i < (parsed[0]?.length ?? 0) ? i : -1;
      }));
    } catch (e) { setRows([]); setMessage((e as Error).message); }
  }
  async function choose(source?: File) {
    reset(); setRows([]); setPasted(""); if (!source) return;
    if (!/\.(csv|tsv)$/i.test(source.name)) { setMessage("Choisissez un fichier CSV ou TSV."); return; }
    const id = generation.current;
    try {
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Lecture impossible."));
        reader.readAsText(source, "utf-8");
      });
      if (id === generation.current) parse(text, /\.tsv$/i.test(source.name) ? "\t" : ",", source.name);
    } catch { if (id === generation.current) setMessage("Lecture du fichier impossible."); }
  }
  async function check() {
    reset(); const id = generation.current;
    try {
      const normalized = new File([normalizeBalance(rows, columns)], sourceName, { type: "text/csv" });
      setChecking(true);
      const response = await previewBalanceImport(folderId, tenant, normalized,currency||undefined);
      if (id === generation.current) { setResult(response); setFile(normalized); }
      if(journal && response.kind==="ready" && response.preview.baseVersion>0){
        const version=response.preview.baseVersion;
        const [drafts,history]=await Promise.all([listDrafts(tenant,folderId),postingHistory(tenant,folderId)]);
        if(id===generation.current && drafts.ok && history.ok)setPriorJournal({applied:history.value.filter(p=>p.importVersion===version).length,drafts:drafts.value.filter(d=>d.importVersion===version && !history.value.some(p=>p.intent.draftId===d.draftId)).length});
      }
    } catch (e) { if (id === generation.current) setMessage((e as Error).message); }
    finally { if (id === generation.current) setChecking(false); }
  }
  async function confirm() {
    if (disabled || busy.current || !file || result?.kind !== "ready") return;
    busy.current = true;
    const preview = result.preview;
    reset();
    try { await onConfirm(file, preview); } finally { busy.current = false; }
  }
  const preview = result?.kind === "ready" ? result.preview : null;
  const affected=new Set([...(preview?.diff.removed??[]),...(preview?.diff.changed??[])].map(l=>l.accountCode));
  const affectedMappings=preview && mapping?.latestImportVersion===preview.baseVersion ? mapping.mappings.filter(m=>affected.has(m.accountCode)) : null;
  const comparableUnit = !!preview && preview.baseVersion === baseCurrency?.version && !!baseCurrency.unit && baseCurrency.unit === preview.currency;
  const affectedNotes=preview && papers?.latestImportVersion===preview.baseVersion ? papers.items.filter(i=>i.workpaper && (!comparableUnit || i.accountCodes?.some(code=>affected.has(code)))) : null;
  return <fieldset disabled={disabled} className="grid min-w-0 gap-3 rounded-lg border p-4">
    {declareCurrency && <label>Devise indiquée sur la balance<input maxLength={3} placeholder="Code ISO de la devise" value={currency} onChange={e=>{reset();setCurrency(e.target.value.toUpperCase());}}/></label>}
    <legend className="px-1 font-semibold">Importer une balance</legend>
    <p>{context}</p>
    <label>Fichier CSV ou TSV <input type="file" accept=".csv,.tsv" onChange={e => void choose(e.target.files?.[0])}/></label>
    <details><summary>Coller depuis un tableur</summary>
      <label>Balance avec en-têtes<textarea className="block w-full border p-2" value={pasted} onChange={e => {
        const text = e.target.value; reset(); setPasted(text); parse(text, "\t", "balance-collee.csv");
      }}/></label></details>
    <a download="modele-balance.csv" href="data:text/csv;charset=utf-8,accountCode%2CaccountLabel%2Cdebit%2Ccredit%0D%0A">Modèle de colonnes CSV</a>
    {rows.length > 0 && <div className="flex flex-wrap gap-3">{fields.map((field, i) =>
      <label key={field}>{labels[i]} <select value={columns[i]} onChange={e => {
        reset(); setColumns(columns.map((v,j) => j === i ? Number(e.target.value) : v));
      }}><option value={-1}>Choisir</option>{rows[0]!.map((h,j) => <option key={j} value={j}>{h || `Colonne ${j+1}`}</option>)}</select></label>)}</div>}
    <Button type="button" variant="outline" disabled={checking || !rows.length} onClick={() => void check()}>Vérifier la balance</Button>
    {checking && <p role="status">Vérification en cours…</p>}
    {message && <p role="alert">{message}</p>}
    {result?.kind === "error" && <div role="alert"><strong>{result.message}</strong><p>{mapping?.latestImportVersion?"La dernière balance confirmée reste la v"+mapping.latestImportVersion+".":mapping?"Aucune balance acceptée sur ce dossier.":"Version active indisponible."}</p>
      {result.errors.length > 0 && <><label className="block">Filtrer les erreurs <input value={filter} onChange={e=>setFilter(e.target.value)}/></label>
      <ul>{result.errors.filter(x => [x.line,x.field,x.message,correction(x.message)].join(" ").toLowerCase().includes(filter.toLowerCase())).map((e,i) =>
        <li key={i}>{e.line && e.field && fields.includes(e.field as typeof fields[number]) && <span>Valeur « {rows[e.line-1]?.[columns[fields.indexOf(e.field as typeof fields[number])]]??""} » · </span>}{e.line ? `Ligne ${e.line} de l’aperçu` : "Balance entière"} · {e.field} {correction(e.message)}</li>)}</ul></>}</div>}
    {preview && <div className="grid gap-2">
      <strong>Aperçu avant import · {preview.lines.length} comptes</strong>
      <p>Débit {preview.totalDebit} · Crédit {preview.totalCredit} · Écart 0</p>
      <p>{preview.baseVersion ? `Base active v${preview.baseVersion}` : "Première version"} · {preview.diff.added.length} ajoutés · {preview.diff.removed.length} retirés · {preview.diff.changed.length} modifiés</p>
      <details><summary>Lignes de la balance</summary><div className="max-h-80 overflow-auto"><table className="workspace-table"><thead><tr>{labels.map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{preview.lines.map(l=><tr key={l.accountCode}><td>{l.accountCode}</td><td>{l.accountLabel}</td><td>{l.debit}</td><td>{l.credit}</td></tr>)}</tbody></table></div></details>
      {preview.baseVersion > 0 && <details><summary>Changements depuis la version active</summary><ul>
        {preview.diff.added.map(x=><li key={x.accountCode}>Ajout · {x.accountCode} {x.accountLabel}</li>)}
        {preview.diff.removed.map(x=><li key={x.accountCode}>Retrait · {x.accountCode} {x.accountLabel}</li>)}
        {preview.diff.changed.map(x=><li key={x.accountCode}>{x.accountCode} · {x.before.accountLabel} ({x.before.debit} / {x.before.credit}) → {x.after.accountLabel} ({x.after.debit} / {x.after.credit})</li>)}
      </ul></details>}
      {preview.baseVersion>0 && <section aria-label="Conséquences du réimport"><h4>Travail concerné</h4>
        {baseCurrency && !comparableUnit && <p>Devise de la base · {(baseCurrency.version===preview.baseVersion ? baseCurrency.unit : null)??"non renseignée"} · Devise de l’aperçu · {preview.currency??"non renseignée"}. L’équivalence des revues doit être réexaminée.</p>}
        {reviewLabel && <p>Revue actuelle · {reviewLabel}. Une conclusion déjà enregistrée reste liée à sa version de balance.</p>}
        <p>{affectedMappings ? affectedMappings.length+" affectation(s) sur les comptes modifiés ou retirés." : "Affectations indisponibles sur cette base."}</p>
        <p>{affectedNotes ? (affectedNotes.length ? "Justifications à vérifier après import · "+affectedNotes.map(i=>i.anchorLabel).join(", ") : "Aucune justification existante liée aux comptes modifiés ou retirés.") : "Périmètre des justifications à confirmer."}</p>
        {journal && <p>{priorJournal ? priorJournal.applied+" mouvement(s) enregistré(s), "+priorJournal.drafts+" brouillon(s) non appliqué(s) dans la version précédente." : "Décompte des écritures indisponible."} Les mouvements restent dans l’historique de cette version. La nouvelle balance sert de base à la revue.</p>}
      </section>}
      <Button type="button" onClick={()=>void confirm()}>Importer cette balance</Button>
    </div>}
  </fieldset>;
}
