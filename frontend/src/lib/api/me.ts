import { z } from "zod";
import { requestJson, type Fetcher } from "./http";

const activeTenantSchema = z.object({
  tenantId: z.string().min(1),
  tenantSlug: z.string().min(1),
  tenantName: z.string().min(1)
});

const meResponseSchema = z.object({
  activeTenant: activeTenantSchema.nullable(),
  memberships:z.array(activeTenantSchema).optional(),
  workspaceCapabilities:z.array(z.string()).optional(),
  effectiveRoles: z.unknown().optional(),
  actor: z.object({ userId:z.string().uuid().optional(), displayName: z.string().min(1).max(200).nullable().optional() }).optional()
});

export type ActiveTenant = z.infer<typeof activeTenantSchema>;
export type EffectiveRolesHint = string[] | null;
export type MeFailureReason = "network_error" | "timeout" | "server_error" | "invalid_response" | "not_found" | "forbidden" | "access_revoked";

export type MeShellState =
  | { kind: "auth_required" }
  | { kind: "tenant_context_required"; memberships?:ActiveTenant[]; actorId?:string }
  | { kind: "profile_unavailable"; reason?: MeFailureReason }
  | { kind: "ready"; activeTenant: ActiveTenant; effectiveRoles: EffectiveRolesHint; displayName?: string; memberships?:ActiveTenant[];actorId?:string; workspaceCapabilities?:string[] };

// A legacy profile can identify the actor without exposing the identifier in the shell.
const profileActors = new WeakMap<MeShellState, string>();
export function sameMeContext(previous: MeShellState | null, next: MeShellState, requireActor = false): boolean {
  const actor = profileActors.get(next);
  return previous !== null && (!requireActor || next.kind !== "ready" || !!actor) && profileActors.get(previous) === actor
    && JSON.stringify(previous) === JSON.stringify(next);
}

export async function loadMeShellState(
  fetcher: Fetcher = fetch,
  requester: typeof requestJson = requestJson, tenantId?:string
): Promise<MeShellState> {
  try {
    const response = await requester("/api/me", { method:"GET",...(tenantId?{headers:{"X-Tenant-Id":tenantId}}:{}) }, fetcher);

    if (response.status === 401) {
      return { kind: "auth_required" };
    }

    if (response.status !== 200) {
      let code: unknown;
      if (response.status === 403) {
        try { code = (await response.json() as { code?: unknown }).code; } catch { /* Status remains authoritative. */ }
      }
      return { kind: "profile_unavailable", reason: response.status === 403
        ? code === "ACCESS_REVOKED" ? "access_revoked" : "forbidden"
        : response.status === 404 ? "not_found" : "server_error" };
    }

    let payload: unknown;
    try { payload = await response.json(); } catch { return { kind: "profile_unavailable", reason: "invalid_response" }; }
    const parsed = meResponseSchema.safeParse(payload);

    if (!parsed.success) {
      return { kind: "profile_unavailable", reason: "invalid_response" };
    }

    const actorId = parsed.data.actor?.userId;
    const choice = actorId && parsed.data.memberships?.length ? { actorId, memberships: parsed.data.memberships } : {};
    if (parsed.data.activeTenant === null) {
      const state: MeShellState = { kind: "tenant_context_required", ...choice };
      if (actorId) profileActors.set(state, actorId);
      return state;
    }

    const state: MeShellState = {
      kind: "ready",
      activeTenant: parsed.data.activeTenant, ...choice,
      ...(parsed.data.workspaceCapabilities?.length ? {workspaceCapabilities:parsed.data.workspaceCapabilities}:{}),
      effectiveRoles: parseEffectiveRolesHint(parsed.data.effectiveRoles),
      ...(parsed.data.actor?.displayName ? { displayName: parsed.data.actor.displayName } : {})
    };
    if (actorId) profileActors.set(state, actorId);
    return state;
  } catch (error) {
    return { kind: "profile_unavailable", reason: error instanceof Error && error.message === "timeout" ? "timeout" : "network_error" };
  }
}

function parseEffectiveRolesHint(value: unknown): EffectiveRolesHint {
  if (value === undefined) {
    return null;
  }

  const parsed = z.array(z.string().min(1)).safeParse(value);
  return parsed.success ? parsed.data : null;
}
