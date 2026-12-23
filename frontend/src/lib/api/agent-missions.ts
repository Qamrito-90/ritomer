import { z } from "zod";
import { requestJson, type Fetcher } from "./http";
import type { ActiveTenant } from "./me";

const uuid = z.string().uuid();
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const integer = z.number().int().positive();
const timestamp = z.string().datetime({ offset: true });
const status = z.enum(["RUNNING", "WAITING", "AGREED", "APPLIED", "REJECTED", "CANCELLED", "EXPIRED", "INTERRUPTED",
  "UNKNOWN_RESULT", "UNAVAILABLE", "STALE", "ABSTAINED"]);
const proposal = z.object({
  id: uuid, version: integer, fingerprint: sha, accountLabel: z.string().min(1), targetCode: z.string().min(1),
  targetLabel: z.string().min(1), evidence: z.array(z.enum(["ACCOUNT_LABEL", "TARGET_TAXONOMY"]))
    .length(2).refine(items => new Set(items).size === 2),
  importVersion: integer, taxonomyVersion: integer, taxonomyHash: sha
});
export const assignmentFolder = "00520000-0000-4000-8000-000000000004";
export const assignmentAccounts = ["1000", "1100", "2000", "3000", "1098", "1099"] as const;
const receipt = z.object({
  action: z.enum(["ACCEPT", "CORRECT", "REJECT"]), baseRevision: integer, proposalId: uuid, proposalVersion: integer,
  fingerprint: sha, proposedTarget: z.string().min(1), correctedTarget: z.string().nullish(),
  appliedTarget: z.string().nullish(), mappingId: uuid.nullish(), actorId: uuid, at: timestamp
});
const mission = z.object({
  decisionMode: z.enum(["REVIEW_ONLY", "ASSIGNMENT"]).default("REVIEW_ONLY"), receipt: receipt.nullish(),
  id: uuid, scope: z.object({ tenantId: uuid, folderId: uuid, actorId: uuid, accountCode: z.enum(assignmentAccounts), role: z.literal("ACCOUNTANT") }),
  startedAt: timestamp, deadline: timestamp, objective: z.string().min(1), status, revision: integer,
  maxReads: z.literal(2), reads: z.number().int().min(0).max(2), maxAttempts: z.literal(1), attempts: z.number().int().min(0).max(1),
  externalBudgetUsd: z.literal(0), externalSpentUsd: z.literal(0), trialId: uuid.nullish(), requestSha256: sha.nullish(), proposal: proposal.nullish()
});
const view = z.object({ mission, history: z.array(z.object({
  revision: integer, at: timestamp, action: z.string().min(1), actorId: uuid.nullish(), proposalId: uuid.nullish(), proposalVersion: integer.nullish(), receipt: receipt.nullish()
})) }).refine(({ mission: m, history }) =>
  history.length === m.revision && history.every((e, i) => e.revision === i + 1) &&
  (!["WAITING", "AGREED", "APPLIED", "REJECTED"].includes(m.status) || !!m.proposal))
  .refine(({ mission: m, history }) => {
    const r = m.receipt, p = m.proposal, e = history[history.length - 1];
    const assignment = m.decisionMode === "ASSIGNMENT";
    if (assignment && m.status === "AGREED") return false;
    if (!(assignment && ["APPLIED", "REJECTED"].includes(m.status))) return !r && m.status !== "APPLIED";
    if (!r || !p || !e || r.actorId !== m.scope.actorId || r.baseRevision !== m.revision - 1 ||
      r.proposalId !== p.id || r.proposalVersion !== p.version || r.fingerprint !== p.fingerprint ||
      r.proposedTarget !== p.targetCode || e.actorId !== r.actorId || e.action !== r.action ||
      e.proposalId !== p.id || e.proposalVersion !== p.version || JSON.stringify(e.receipt) !== JSON.stringify(r)) return false;
    if (r.action === "REJECT") return m.status === "REJECTED" && !r.correctedTarget && !r.appliedTarget && !r.mappingId;
    return m.status === "APPLIED" && !!r.mappingId && (r.action === "ACCEPT"
      ? !r.correctedTarget && r.appliedTarget === r.proposedTarget
      : !!r.correctedTarget && r.correctedTarget !== r.proposedTarget && r.appliedTarget === r.correctedTarget);
  });
export type MissionView = z.infer<typeof view>;
export type MissionAction = "AGREE" | "ACCEPT" | "CORRECT" | "REJECT" | "CANCEL";
export const missionOpen = (v: MissionView) => ["RUNNING", "WAITING"].includes(v.mission.status);

export class MissionHttpError extends Error {
  constructor(readonly status: number) { super("mission_" + status); }
}

async function call(tenant: ActiveTenant, folder: string, account: string, suffix: string, body: unknown, fetcher: Fetcher) {
  let payload: unknown;
  const response = await requestJson(`/api/closing-folders/${encodeURIComponent(folder)}/accounts/${encodeURIComponent(account)}/missions${suffix}`,
    { method: body === undefined ? "GET" : "POST", headers: { "X-Tenant-Id": tenant.tenantId,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: JSON.stringify(body) },
    async (url, init) => {
      const result = await fetcher(url, init);
      if (result.ok) payload = await result.json();
      return result;
    }, body === undefined ? 5000 : 35000);
  if (!response.ok) throw new MissionHttpError(response.status);
  return payload;
}

function verifyScope(v: MissionView, tenant: ActiveTenant, folder: string, account: string, id?: string) {
  if (v.mission.scope.tenantId !== tenant.tenantId || v.mission.scope.folderId !== folder || v.mission.scope.accountCode !== account || (id && v.mission.id !== id)) {
    throw new Error("mission_context");
  }
  return v;
}
export async function listMissions(tenant: ActiveTenant, folder: string, account: string, fetcher: Fetcher = fetch) {
  return z.array(view).parse(await call(tenant, folder, account, "", undefined, fetcher)).map(v => verifyScope(v, tenant, folder, account));
}
export async function startMission(tenant: ActiveTenant, folder: string, account: string, id: string, fetcher: Fetcher = fetch) {
  return verifyScope(view.parse(await call(tenant, folder, account, "", { missionId: id }, fetcher)), tenant, folder, account, id);
}
export async function decideMission(tenant: ActiveTenant, folder: string, account: string, v: MissionView, action: MissionAction, targetCode?: string, fetcher: Fetcher = fetch) {
  verifyScope(v, tenant, folder, account);
  const m = v.mission;
  const body = { action, revision: m.revision, proposalId: m.proposal?.id ?? null, proposalVersion: m.proposal?.version ?? null, ...(action === "CORRECT" ? { targetCode } : {}) };
  return verifyScope(view.parse(await call(tenant, folder, account, "/" + encodeURIComponent(m.id) + "/decisions", body, fetcher)), tenant, folder, account, m.id);
}
