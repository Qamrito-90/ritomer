import { z } from "zod";
import { requestJson } from "./http";
import type { ActiveTenant } from "./me";

const money = z.string().regex(/^-?\d+(\.\d+)?$/);
const line = z.object({ accountCode: z.string(), debit: money, credit: money });
const draft = z.object({
  draftId: z.string().uuid(), revision: z.number().int().positive(), importVersion: z.number().int().positive(),
  date: z.string(), description: z.string(), lines: z.array(line), replacementFor:z.string().uuid().nullable().optional()
});
const impact = z.object({ accountCode: z.string(), current: money, movement: money, projected: money });
const preview = z.object({ basis: z.object({ importVersion: z.number(), journalRevision: z.number() }), impacts: z.array(impact) });
export type JournalDraft = z.infer<typeof draft>;
export type JournalPreview = z.infer<typeof preview>;
export type DraftEdit = Omit<JournalDraft, "draftId" | "revision"> & { commandId: string; expectedRevision: number };
export type JournalResult<T> = { ok: true; value: T } | { ok: false; status: number };

async function send<T>(tenant: ActiveTenant, folder: string, route: string, schema: z.ZodType<T,z.ZodTypeDef,unknown>, edit?: object, method = edit ? "PUT" : "GET"): Promise<JournalResult<T>> {
  try {
    const response = await requestJson(`/api/closing-folders/${encodeURIComponent(folder)}/adjustment-journal${route}`, {
      method,
      headers: { "X-Tenant-Id": tenant.tenantId, ...(edit ? { "Content-Type": "application/json" } : {}) },
      ...(edit ? { body: JSON.stringify(edit) } : {})
    });
    if (!response.ok) return { ok: false, status: response.status };
    const parsed = schema.safeParse(await response.json());
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false, status: 502 };
  } catch { return { ok: false, status: 0 }; }
}
export const listDrafts = (tenant: ActiveTenant, folder: string) => send(tenant, folder, "", z.array(draft));
export const saveDraft = (tenant: ActiveTenant, folder: string, id: string, edit: DraftEdit) =>
  send(tenant, folder, "/drafts/" + encodeURIComponent(id), draft, edit);
export const previewDraft = (tenant: ActiveTenant, folder: string, d: JournalDraft) =>
  send(tenant, folder, "/drafts/" + encodeURIComponent(d.draftId) + "/preview?revision=" + d.revision, preview);

const hash = z.string().regex(/^[0-9a-f]{64}$/);
const id = z.string().uuid();
const intentSchema = z.object({draftId:id, draftRevision:z.number().int().positive(), originalId:id.nullable().default(null), date:z.string(), reason:z.string()});
const posting = z.object({id, commandId:id, previewHash:hash, importVersion:z.number().int().positive(),
  journalRevision:z.number().int().positive(), authorId:id, savedAt:z.string(), kind:z.enum(["APPLY","REVERSAL"]),
  intent:intentSchema, lines:z.array(line)}).refine(p => (p.kind==="APPLY") === (p.intent.originalId===null));
const declaration = z.object({commandId:id, importVersion:z.number().int().positive(), basisHash:hash,
  noEntries:z.boolean(), reason:z.string(), authorId:id, savedAt:z.string()});
const disposition = z.object({commandId:id,draftId:id,revision:z.number().int().positive(),importVersion:z.number().int().positive(),reason:z.string(),actorId:id,savedAt:z.string()});
const preparation = z.object({basis:z.object({importVersion:z.number().int().positive(),hash,openDrafts:z.array(id)}),last:declaration.nullable().default(null),dispositions:z.array(disposition)});
const confirmable = z.object({hash,preview});
export type PostingIntent = z.infer<typeof intentSchema>;
export type PostedAdjustment = z.infer<typeof posting>;
export type PreparationState = z.infer<typeof preparation>;
export const postingHistory = (tenant:ActiveTenant,folder:string)=>send(tenant,folder,"/history",z.array(posting));
export const preparationBasis = (tenant:ActiveTenant,folder:string)=>send(tenant,folder,"/preparation-basis",preparation);
export const previewPosting = (tenant:ActiveTenant,folder:string,intent:PostingIntent)=>
  send(tenant,folder,"/postings/preview",confirmable,intent,"POST");
export const confirmPosting = (tenant:ActiveTenant,folder:string,commandId:string,intent:PostingIntent,previewHash:string)=>
  send(tenant,folder,"/postings",posting,{commandId,intent,previewHash},"POST");
export const declarePreparation = (tenant:ActiveTenant,folder:string,commandId:string,basisHash:string,noEntries:boolean,reason:string)=>
  send(tenant,folder,"/preparations",declaration,{commandId,basisHash,noEntries,reason},"POST");

export const discardDraft=(tenant:ActiveTenant,folder:string,draft:JournalDraft,commandId:string,reason:string)=>
  send(tenant,folder,"/drafts/"+encodeURIComponent(draft.draftId)+"/dispositions",disposition,{commandId,revision:draft.revision,importVersion:draft.importVersion,reason},"POST");

export function journalTotals(lines: JournalDraft["lines"]) {
  const values = lines.flatMap(line => [line.debit, line.credit]);
  if (!values.every(value => /^\d+(\.\d+)?$/.test(value))) return null;
  const scale = Math.max(2, ...values.map(value => value.split(".")[1]?.length ?? 0));
  const units = (value: string) => {
    const [whole, fraction = ""] = value.split(".");
    return BigInt(whole + fraction.padEnd(scale, "0"));
  };
  const format = (amount: bigint) => {
    const digits = (amount < 0n ? -amount : amount).toString().padStart(scale + 1, "0");
    return (amount < 0n ? "-" : "") + digits.slice(0, -scale) + "." + digits.slice(-scale);
  };
  const debit = lines.reduce((sum, line) => sum + units(line.debit), 0n);
  const credit = lines.reduce((sum, line) => sum + units(line.credit), 0n);
  return {debit:format(debit), credit:format(credit), difference:format(debit - credit), balanced:debit === credit};
}
export function accountJournalAmounts(line:JournalDraft["lines"][number], version:number|null, history:PostedAdjustment[]|null) {
  if(!version || !history)return null;
  const moves=history.filter(entry=>entry.importVersion===version).flatMap(entry=>entry.lines.filter(part=>part.accountCode===line.accountCode));
  const adjustment=journalTotals(moves), adjusted=journalTotals([line,...moves]);
  return adjustment && adjusted ? {adjustment:adjustment.difference, adjusted:adjusted.difference} : null;
}
