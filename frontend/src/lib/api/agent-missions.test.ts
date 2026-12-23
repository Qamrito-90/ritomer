import { afterEach, expect, it, vi } from "vitest";
import { decideMission, listMissions, startMission } from "./agent-missions";
import type { Fetcher } from "./http";

const tenant = { tenantId: "036a0000-0000-4000-8000-000000000001", tenantSlug: "demo", tenantName: "Demo" };
const folder = "00480000-0000-4000-8000-000000000004";
const id = "11111111-1111-4111-8111-111111111111";
const at = "2026-12-02T15:16:16Z";
const actorId = "036a0000-0000-4000-8000-000000000002";
const result = { mission: { id, scope: { tenantId: tenant.tenantId, folderId: folder, actorId, accountCode: "1000", role: "ACCOUNTANT" },
  startedAt: at, deadline: "2026-12-02T15:18:16Z", objective: "Préparer", status: "RUNNING", revision: 1,
  maxReads: 2, reads: 0, maxAttempts: 1, attempts: 0, externalBudgetUsd: 0, externalSpentUsd: 0 },
history: [{ revision: 1, at, action: "STARTED", actorId }] };
afterEach(() => vi.unstubAllGlobals());
it("reads assignment mode for either registered folder and preserves HTTP denial", async () => {
  for (const folderId of [id, actorId]) {
    const wire = { ...result, mission: { ...result.mission, decisionMode: "ASSIGNMENT", scope: { ...result.mission.scope, folderId } } };
    const [view] = await listMissions(tenant, folderId, "1000", async () => Response.json([wire]));
    expect(view.mission.decisionMode).toBe("ASSIGNMENT");
  }
  for (const status of [401, 403, 404, 503]) {
    await expect(listMissions(tenant, folder, "1000", async () => new Response(null, { status }))).rejects.toMatchObject({ status });
  }
});
it("reads become tenant-scoped GETs and commands pin the run and revision", async () => {
  const transport = vi.fn<Fetcher>(async (_url, options) => Response.json(options?.method === "GET" ? [result] : result));
  const [v] = await listMissions(tenant, folder, "1000", transport);
  await startMission(tenant, folder, "1000", id, transport);
  await decideMission(tenant, folder, "1000", v, "CANCEL", undefined, transport);
  expect(transport.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "POST", "POST"]);
  expect(transport.mock.calls[0][1]?.credentials).toBe("same-origin");
  expect(new Headers(transport.mock.calls[0][1]?.headers).get("X-Tenant-Id")).toBe(tenant.tenantId);
  expect(transport.mock.calls[2][0]).toMatch(new RegExp(id + "/decisions$"));
  expect(JSON.parse(String(transport.mock.calls[2][1]?.body))).toEqual({ action: "CANCEL", revision: 1, proposalId: null, proposalVersion: null });
});
it("discards foreign folder, tenant, mission and incomplete history even after an HTTP success", async () => {
  const foreign = "99999999-9999-4999-8999-999999999999";
  await expect(listMissions(tenant, foreign, "1000", async () => Response.json([result]))).rejects.toThrow();
  await expect(listMissions({ ...tenant, tenantId: foreign }, folder, "1000", async () => Response.json([result]))).rejects.toThrow();
  await expect(startMission(tenant, folder, "1000", foreign, async () => Response.json(result))).rejects.toThrow();
  await expect(listMissions(tenant, folder, "1000", async () => Response.json([{ ...result, history: [] }]))).rejects.toThrow();
});
