import { z } from "zod";
import { requestJson, type Fetcher } from "./http";
import type { ActiveTenant } from "./me";

const uuid = z.string().uuid();
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const integer = z.number().int().positive();
const timestamp = z.string().datetime({ offset: true });
const status = z.enum(["RUNNING", "WAITING", "AGREED", "REJECTED", "CANCELLED", "EXPIRED", "INTERRUPTED",
  "UNKNOWN_RESULT", "UNAVAILABLE", "STALE", "ABSTAINED"]);
const proposal = z.object({
  id: uuid, version: integer, fingerprint: sha, accountLabel: z.string().min(1), targetCode: z.string().min(1),
  targetLabel: z.string().min(1), evidence: z.array(z.enum(["ACCOUNT_LABEL", "TARGET_TAXONOMY"]))
    .length(2).refine(items => new Set(items).size === 2),
  importVersion: integer, taxonomyVersion: integer, taxonomyHash: sha
});
const mission = z.object({
  id: uuid, scope: z.object({ tenantId: uuid, folderId: uuid, actorId: uuid, accountCode: z.literal("1000"), role: z.literal("ACCOUNTANT") }),
  startedAt: timestamp, deadline: timestamp, objective: z.string().min(1), status, revision: integer,
  maxReads: z.literal(2), reads: z.number().int().min(0).max(2), maxAttempts: z.literal(1), attempts: z.number().int().min(0).max(1),
  externalBudgetUsd: z.literal(0), externalSpentUsd: z.literal(0), trialId: uuid.nullish(), requestSha256: sha.nullish(), proposal: proposal.nullish()
});
const view = z.object({ mission, history: z.array(z.object({
  revision: integer, at: timestamp, action: z.string().min(1), actorId: uuid.nullish(), proposalId: uuid.nullish(), proposalVersion: integer.nullish()
})) }).refine(({ mission: m, history }) =>
  history.length === m.revision && history.every((e, i) => e.revision === i + 1) &&
  (!["WAITING", "AGREED", "REJECTED"].includes(m.status) || !!m.proposal));
export type MissionView = z.infer<typeof view>;
export type MissionAction = "AGREE" | "REJECT" | "CANCEL";
export const missionOpen = (v: MissionView) => ["RUNNING", "WAITING"].includes(v.mission.status);

async function call(tenant: ActiveTenant, folder: string, suffix: string, body: unknown, fetcher: Fetcher) {
  let payload: unknown;
  const response = await requestJson(`/api/closing-folders/${encodeURIComponent(folder)}/accounts/1000/missions${suffix}`,
    { method: body === undefined ? "GET" : "POST", headers: { "X-Tenant-Id": tenant.tenantId,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: JSON.stringify(body) },
    async (url, init) => {
      const result = await fetcher(url, init);
      if (result.ok) payload = await result.json();
      return result;
    }, body === undefined ? 5000 : 35000);
  if (!response.ok) throw new Error("mission_" + response.status);
  return payload;
}

function verifyScope(v: MissionView, tenant: ActiveTenant, folder: string, id?: string) {
  if (v.mission.scope.tenantId !== tenant.tenantId || v.mission.scope.folderId !== folder || (id && v.mission.id !== id)) {
    throw new Error("mission_context");
  }
  return v;
}
export async function listMissions(tenant: ActiveTenant, folder: string, fetcher: Fetcher = fetch) {
  return z.array(view).parse(await call(tenant, folder, "", undefined, fetcher)).map(v => verifyScope(v, tenant, folder));
}
export async function startMission(tenant: ActiveTenant, folder: string, id: string, fetcher: Fetcher = fetch) {
  return verifyScope(view.parse(await call(tenant, folder, "", { missionId: id }, fetcher)), tenant, folder, id);
}
export async function decideMission(tenant: ActiveTenant, folder: string, v: MissionView, action: MissionAction, fetcher: Fetcher = fetch) {
  verifyScope(v, tenant, folder);
  const m = v.mission;
  const body = { action, revision: m.revision, proposalId: m.proposal?.id ?? null, proposalVersion: m.proposal?.version ?? null };
  return verifyScope(view.parse(await call(tenant, folder, "/" + encodeURIComponent(m.id) + "/decisions", body, fetcher)), tenant, folder, m.id);
}
