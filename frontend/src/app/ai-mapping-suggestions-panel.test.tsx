import { act } from "react";
import { RouterProvider } from "react-router-dom";
import { assignmentFolder } from "../lib/api/agent-missions";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiMappingSuggestionsPanel } from "./ai-mapping-suggestions-panel";
import type { MappingSuggestionsReadModel } from "../lib/api/mapping-suggestions";
import type { MappingSuggestionsV2ReadModel } from "../lib/api/mapping-suggestions-v2";

const ACTIVE_TENANT = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  tenantSlug: "tenant-alpha",
  tenantName: "Tenant Alpha"
};

const CLOSING_FOLDER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

it.each([200, 403, 404, 503])("checks shared account eligibility before enabling a launch (%i)", async status => {
  const transport = vi.fn<typeof fetch>(async url => String(url).endsWith("/missions")
    ? Response.json([], { status })
    : Response.json({ closingFolderId: CLOSING_FOLDER_ID, state: "DISABLED", latestImportVersion: null,
      taxonomyVersion: 2, errors: [], suggestions: [] }));
  vi.stubGlobal("fetch", transport);
  try {
    render(<AiMappingSuggestionsPanel sharedMissions activeTenant={ACTIVE_TENANT} closingFolderId={CLOSING_FOLDER_ID} accountCode="1100" />);
    if (status === 200) {
      await waitFor(() => expect(screen.getByRole("button", { name: "Lancer la mission" })).toBeEnabled());
    } else if (status === 404) {
      await waitFor(() => expect(screen.queryByRole("button", { name: "Lancer la mission" })).toBeNull());
    } else {
      await screen.findByText(/Suivi indisponible/);
      expect(screen.getByRole("button", { name: "Lancer la mission" })).toBeDisabled();
    }
    expect(transport.mock.calls.some(([url]) => String(url).endsWith("/missions"))).toBe(true);
    expect(transport.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  } finally { vi.unstubAllGlobals(); }
});

it("records agreement on the displayed version and rereads the mission on remount without a mapping write", async () => {
  vi.stubEnv("VITE_RITOMER_AGENT_MISSIONS", "true");
  const folder = "00480000-0000-4000-8000-000000000004";
  const id = "11111111-1111-4111-8111-111111111110";
  const author = "036a0000-0000-4000-8000-000000000002";
  const proposalId = "22222222-2222-4222-8222-222222222222";
  const at = "2026-12-02T15:16:16Z";
  let agreed = false;
  function snapshot() {
    const initial = { revision: 1, at, action: "AWAITING_DECISION", proposalId, proposalVersion: 1 };
    return { mission: { id, scope: { tenantId: ACTIVE_TENANT.tenantId, folderId: folder, actorId: author, role: "ACCOUNTANT", accountCode: "1000" },
      status: agreed ? "AGREED" : "WAITING", objective: "Préparer", startedAt: at, deadline: "2026-12-02T15:18:16Z",
      reads: 2, maxReads: 2, attempts: 1, maxAttempts: 1, externalBudgetUsd: 0, externalSpentUsd: 0, revision: agreed ? 2 : 1,
      proposal: { id: proposalId, version: 1, fingerprint: "a".repeat(64), accountLabel: "Local Bank CHF", targetCode: "CASH", targetLabel: "Cash",
        evidence: ["ACCOUNT_LABEL", "TARGET_TAXONOMY"], importVersion: 1, taxonomyVersion: 2, taxonomyHash: "b".repeat(64) } },
      history: agreed ? [initial, { ...initial, revision: 2, action: "AGREED", actorId: author }] : [initial] };
  }
  const transport = vi.fn<typeof fetch>(async (url, options) => {
    if (options?.method === "GET") return Response.json([snapshot()]);
    expect(String(url)).toMatch(new RegExp(id + "/decisions$"));
    expect(JSON.parse(String(options?.body))).toEqual({ action: "AGREE", revision: 1, proposalId, proposalVersion: 1 });
    agreed = true;
    return Response.json(snapshot());
  });
  vi.stubGlobal("fetch", transport);
  try {
    const card = <AiMappingSuggestionsPanel activeTenant={{...ACTIVE_TENANT}} closingFolderId={folder} />;
    const first = render(card);
    await userEvent.click(await screen.findByRole("button", { name: "Enregistrer mon accord sans affecter le compte" }));
    expect(await screen.findByText("Accord enregistré sans affectation")).toBeInTheDocument();
    first.unmount();
    render(card);
    expect(await screen.findByText("Accord enregistré sans affectation")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Suivre la mission"));
    expect(screen.getByText(new RegExp(proposalId))).toBeVisible();
    expect(screen.getByText(new RegExp(author))).toBeVisible();
    expect(transport.mock.calls.filter(([, options]) => options?.method !== "GET")).toHaveLength(1);
  } finally { vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
});

it("reuses the original mission id after an unconfirmed start and a dossier remount", async () => {
  vi.stubEnv("VITE_RITOMER_AGENT_MISSIONS", "true");
  const tenant = { ...ACTIVE_TENANT };
  const folder = "00480000-0000-4000-8000-000000000004";
  const ids: string[] = [];
  const transport = vi.fn<typeof fetch>(async (_url, options) => {
    if (options?.method === "GET") return Response.json([]);
    ids.push(JSON.parse(String(options?.body)).missionId);
    throw new Error("response interrupted");
  });
  vi.stubGlobal("fetch", transport);
  try {
    const card = <AiMappingSuggestionsPanel activeTenant={tenant} closingFolderId={folder} />;
    const first = render(card);
    const start = await screen.findByRole("button", { name: "Lancer la mission" });
    await waitFor(() => expect(start).toBeEnabled());
    await userEvent.click(start);
    await waitFor(() => expect(start).toBeEnabled());
    first.unmount();
    render(card);
    const retry = await screen.findByRole("button", { name: "Lancer la mission" });
    await waitFor(() => expect(retry).toBeEnabled());
    expect(ids).toHaveLength(1);
    await userEvent.click(retry);
    await waitFor(() => expect(ids).toEqual([ids[0], ids[0]]));
    expect(ids[0]).toMatch(/^[a-f0-9-]{36}$/);
  } finally { vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
});

it("posts the selected correction on the displayed account and recovers its persisted receipt after losing the response", async () => {
  vi.stubEnv("VITE_RITOMER_AGENT_MISSIONS", "true");
  const folder = "00520000-0000-4000-8000-000000000004";
  const id = "11111111-1111-4111-8111-111111111110";
  const actorId = "036a0000-0000-4000-8000-000000000002";
  const pid = "22222222-2222-4222-8222-222222222222";
  const at = "2026-12-05T10:00:00Z";
  const p = { id: pid, version: 1, fingerprint: "a".repeat(64), accountLabel: "Clients", targetCode: "CASH",
    targetLabel: "Banque", evidence: ["ACCOUNT_LABEL", "TARGET_TAXONOMY"], importVersion: 1, taxonomyVersion: 2, taxonomyHash: "b".repeat(64) };
  const r = { action: "CORRECT", baseRevision: 1, proposalId: pid, proposalVersion: 1, fingerprint: p.fingerprint,
    proposedTarget: "CASH", correctedTarget: "CLIENTS", appliedTarget: "CLIENTS", mappingId: id, actorId, at };
  let saved = false;
  const refresh = vi.fn(async () => ({mappingFailed:false}));
  const transport = vi.fn<typeof fetch>(async (url, init) => {
    expect(String(url)).toContain("/accounts/1100/missions");
    if (init?.method === "POST") {
      expect(JSON.parse(String(init.body))).toEqual({action:"CORRECT", revision:1, proposalId:pid, proposalVersion:1, targetCode:"CLIENTS"});
      saved = true;
      throw new Error("response lost after commit");
    }
    const event = { revision:1, at, action:"AWAITING_DECISION", proposalId:pid, proposalVersion:1 };
    return Response.json([{ mission:{ id, decisionMode:"ASSIGNMENT", scope:{tenantId:ACTIVE_TENANT.tenantId,folderId:folder,actorId,accountCode:"1100",role:"ACCOUNTANT"},
      status:saved?"APPLIED":"WAITING",objective:"Préparer le compte",startedAt:at,deadline:at,reads:2,maxReads:2,attempts:1,maxAttempts:1,
      externalBudgetUsd:0,externalSpentUsd:0,revision:saved?2:1,proposal:p,receipt:saved?r:null}, history:saved?[event,{...event,revision:2,action:"CORRECT",actorId,receipt:r}]:[event]}]);
  });
  vi.stubGlobal("fetch",transport);
  try {
    const view = render(<AiMappingSuggestionsPanel activeTenant={ACTIVE_TENANT} closingFolderId={folder} />);
    expect(transport).not.toHaveBeenCalled();
    view.rerender(<AiMappingSuggestionsPanel activeTenant={ACTIVE_TENANT} closingFolderId={folder} accountCode="1100"
      onReadMissionMapping={refresh} selectableTargets={[{code:"CLIENTS",label:"Clients",selectable:true}]} />);
    await userEvent.selectOptions(await screen.findByLabelText("Rubrique corrigée"),"CLIENTS");
    await userEvent.click(screen.getByRole("button",{name:"Corriger et appliquer"}));
    expect(await screen.findByText(/rubrique appliquée CLIENTS/)).toBeVisible();
    await userEvent.click(screen.getByText("Suivre la mission"));
    expect(screen.getByText("Référence de l’affectation enregistrée " + r.mappingId, {exact:false})).toBeVisible();
    expect(refresh).toHaveBeenCalled();
    expect(transport.mock.calls.filter(([,init])=>init?.method==="POST")).toHaveLength(1);
  } finally { vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
});

it("refreshes the account and its four dependent views after ACCEPT then CORRECT, preserving the manual draft", async () => {
  vi.stubEnv("VITE_RITOMER_AGENT_MISSIONS", "true");
  const folder = assignmentFolder;
  const base = "/api/closing-folders/" + folder;
  const actorId = "036a0000-0000-4000-8000-000000000002";
  const at = "2026-12-05T10:00:00Z";
  const accounts = ["1000", "1100"];
  const targets = ["CASH", "CLIENTS", "DRAFT"].map(code => ({ code, label: code, selectable: true }));
  const lines = accounts.map(code => ({ accountCode: code, accountLabel: "Compte " + code, debit: "100", credit: "0" }));
  const decisions = new Map<string, "ACCEPT" | "CORRECT">();
  const targetFor = (action: string) => action === "ACCEPT" ? "CASH" : "CLIENTS";
  const requests: string[] = [];
  let holdNextMapping = false;
  let notifyHeld!: () => void;
  let release!: () => void;
  const held = new Promise<void>(resolve => { notifyHeld = resolve; });
  const released = new Promise<void>(resolve => { release = resolve; });
  let notifyPosting!: () => void;
  let finishPosting!: () => void;
  const posting = new Promise<void>(resolve => { notifyPosting = resolve; });
  const canCommit = new Promise<void>(resolve => { finishPosting = resolve; });
  function mission(code: string) {
    const id = "11111111-1111-4111-8111-11111111" + code;
    const proposalId = "22222222-2222-4222-8222-22222222" + code;
    const action = decisions.get(code);
    const proposal = { id: proposalId, version: 1, fingerprint: "a".repeat(64), accountLabel: "Compte " + code,
      targetCode: "CASH", targetLabel: "CASH", evidence: ["ACCOUNT_LABEL", "TARGET_TAXONOMY"],
      importVersion: 1, taxonomyVersion: 2, taxonomyHash: "b".repeat(64) };
    const receipt = action && { action, baseRevision: 1, proposalId, proposalVersion: 1, fingerprint: proposal.fingerprint,
      proposedTarget: "CASH", correctedTarget: action === "CORRECT" ? "CLIENTS" : null,
      appliedTarget: targetFor(action), mappingId: id, actorId, at };
    const event = { revision: 1, at, action: "AWAITING_DECISION", proposalId, proposalVersion: 1 };
    return { mission: { id, decisionMode: "ASSIGNMENT", scope: { tenantId: ACTIVE_TENANT.tenantId, folderId: folder, actorId,
      accountCode: code, role: "ACCOUNTANT" }, status: action ? "APPLIED" : "WAITING", objective: "Examiner " + code,
      startedAt: at, deadline: at, reads: 2, maxReads: 2, attempts: 1, maxAttempts: 1, externalBudgetUsd: 0,
      externalSpentUsd: 0, revision: action ? 2 : 1, proposal, receipt },
      history: action ? [event, { ...event, revision: 2, action, actorId, receipt }] : [event] };
  }
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => {
    const path = String(url);
    requests.push((init?.method ?? "GET") + " " + path);
    const code = accounts.find(account => path.startsWith(base + "/accounts/" + account + "/missions"));
    if (code) {
      if (init?.method !== "POST") return Response.json([mission(code)]);
      const action = code === "1000" ? "ACCEPT" : "CORRECT";
      const { id, proposal } = mission(code).mission;
      expect(path).toBe(base + "/accounts/" + code + "/missions/" + id + "/decisions");
      expect(JSON.parse(String(init.body))).toEqual({ action, revision: 1, proposalId: proposal.id,
        proposalVersion: 1, ...(action === "CORRECT" ? { targetCode: "CLIENTS" } : {}) });
      if (action === "CORRECT") { notifyPosting(); await canCommit; }
      decisions.set(code, action);
      return Response.json(mission(code));
    }
    const mapped = decisions.size;
    const mappings = [...decisions].map(([accountCode, action]) => ({ accountCode, targetCode: targetFor(action) }));
    const summary = { total: 2, mapped, unmapped: 2 - mapped };
    const coverage = { totalLines: 2, mappedLines: mapped, unmappedLines: 2 - mapped, mappedShare: String(mapped / 2) };
    const total = String(mapped * 100);
    const projection = { closingFolderId: folder, latestImportVersion: 1 };
    const groups = (codes: string[]) => codes.map(code => ({ code, label: code, total: code === "BS.ASSET" ? total : "0", breakdowns: [] }));
    switch (path) {
      case "/api/session/bootstrap": return Response.json({ sessionState: "AUTHENTICATED", localLoginAvailable: true,
        csrf: { headerName: "X-CSRF-TOKEN", token: "test-session" } });
      case "/api/me": return Response.json({ activeTenant: ACTIVE_TENANT, effectiveRoles: ["ACCOUNTANT"],
        actor: { userId: actorId, subject: "test-accountant", displayName: "Comptable" } });
      case base: return Response.json({ id: folder, tenantId: ACTIVE_TENANT.tenantId, name: "Dossier M4",
        periodStartOn: "2026-01-01", periodEndOn: "2026-12-31", externalRef: null, status: "DRAFT" });
      case base + "/mappings/manual": {
        const response = Response.json({ ...projection, taxonomyVersion: 2, targets, lines, summary, mappings });
        if (holdNextMapping) {
          holdNextMapping = false;
          notifyHeld();
          await released;
        }
        return response;
      }
      case base + "/controls": return Response.json({ ...projection, closingFolderStatus: "DRAFT", latestImportPresent: true,
        readiness: mapped === 2 ? "READY" : "BLOCKED", mappingSummary: summary, controls: [
          { code: "LATEST_VALID_BALANCE_IMPORT_PRESENT", status: "PASS", severity: "BLOCKER", message: "Balance importée" },
          { code: "MANUAL_MAPPING_COMPLETE_ON_LATEST_IMPORT", status: mapped === 2 ? "PASS" : "FAIL", severity: "BLOCKER", message: "Affectations" }],
        nextAction: null, unmappedAccounts: lines.filter(line => !decisions.has(line.accountCode)) });
      case base + "/financial-summary": return Response.json({ ...projection, statementState: mapped === 2 ? "PREVIEW_READY" : "PREVIEW_PARTIAL",
        coverage, unmappedBalanceImpact: { debitTotal: String(200 - mapped * 100), creditTotal: "0", netDebitMinusCredit: String(200 - mapped * 100) },
        balanceSheetSummary: { assets: total, liabilities: "0", equity: "0", currentPeriodResult: "0", totalAssets: total, totalLiabilitiesAndEquity: "0" },
        incomeStatementSummary: { revenue: "0", expenses: "0", netResult: "0" } });
      case base + "/financial-statements/structured": return Response.json(mapped < 2 ? { ...projection, statementState: "BLOCKED",
        presentationType: "STRUCTURED_PREVIEW", isStatutory: false, coverage, balanceSheet: null, incomeStatement: null } : { ...projection, statementState: "PREVIEW_READY",
        presentationType: "STRUCTURED_PREVIEW", isStatutory: false, coverage, balanceSheet: {
          groups: groups(["BS.ASSET","BS.LIABILITY","BS.EQUITY"]), totals: { totalAssets: total, totalLiabilities: "0",
            totalEquity: "0", currentPeriodResult: "0", totalLiabilitiesAndEquity: "0" } },
        incomeStatement: { groups: groups(["PL.REVENUE","PL.EXPENSE"]), totals: { totalRevenue: "0", totalExpenses: "0", netResult: "0" } } });
      case base + "/workpapers": return Response.json({ ...projection, closingFolderStatus: "DRAFT", readiness: "READY",
        summaryCounts: { totalCurrentAnchors: mapped, withWorkpaperCount: 0, readyForReviewCount: 0, reviewedCount: 0, staleCount: 0, missingCount: mapped },
        items: mappings.map(m => ({ anchorCode: m.targetCode, anchorLabel: m.targetCode, statementKind: "BALANCE_SHEET", breakdownType: "SECTION",
          isCurrentStructure: true, accountCodes: [m.accountCode], workpaper: null, documents: [], documentVerificationSummary: null })), staleWorkpapers: [] });
      default: return new Response(null, { status: 404 });
    }
  }));
  const { createAppMemoryRouter, browserRouter } = await import("./router");
  browserRouter.dispose();
  const router = createAppMemoryRouter(["/closing-folders/" + folder + "#mapping"]);
  const view = render(<RouterProvider router={router} />);
  const user = userEvent.setup();
  const tab = (name: string) => user.click(screen.getByRole("tab", { name }));
  function value(section: HTMLElement, label: string) {
    const term = within(section).getByText(label, { selector: "dt, dt span", exact: true });
    return term.closest("dt")?.nextElementSibling;
  }
  async function checkViews(mapped: number) {
    await tab("Revue");
    const review = screen.getByRole("heading", { name: "Resume de preparation" }).closest("section")!;
    await waitFor(() => expect(value(review, "comptes mappes")).toHaveTextContent(String(mapped)));
    await tab("États");
    const balance = screen.getByRole("heading", { name: "Bilan synthetique" }).closest("section")!;
    expect(value(balance, "Total actifs")).toHaveTextContent(String(100 * mapped));
    const statements = screen.getByRole("heading", { name: "Etat de la previsualisation structuree" }).closest("section")!;
    expect(value(statements, "Lignes mappees")).toHaveTextContent(String(mapped));
    await tab("Justifications");
    const papers = screen.getByRole("tabpanel", { name: "Justifications" });
    expect(value(papers, "Rubriques a documenter")).toHaveTextContent(String(mapped));
    await tab("Mapping");
  }
  try {
    await screen.findByRole("button", { name: "Ouvrir le compte 1000" });
    await checkViews(0);
    for (const [index, code] of accounts.entries()) {
      await user.click(screen.getByRole("button", { name: "Ouvrir le compte " + code }));
      const accountSheet = () => within(screen.getByRole("complementary", { name: "Détail du compte " + code }));
      let sheet = accountSheet();
      await user.selectOptions(sheet.getByLabelText("Cible", { exact: true }), "DRAFT");
      if (!sheet.getByText("Assistance · compte " + code).closest("details")?.open) {
        await user.click(sheet.getByRole("button", { name: "Assistance pour ce compte" }));
      }
      const action = index === 0 ? "ACCEPT" : "CORRECT";
      if (action === "CORRECT") await user.selectOptions(await sheet.findByLabelText("Rubrique corrigée"), "CLIENTS");
      await user.click(await sheet.findByRole("button", { name: action === "ACCEPT" ? "Appliquer la proposition" : "Corriger et appliquer" }));
      if (action === "CORRECT") {
        await posting;
        await user.click(screen.getByRole("button", { name: "Ouvrir le compte 1000" }));
        const other = within(screen.getByRole("complementary", { name: "Détail du compte 1000" }));
        await other.findByText(/rubrique appliquée CASH/);
        await act(async () => { finishPosting(); });
        await act(async () => { release(); });
        // Check shared projections before reopening the account whose POST was in flight.
        await checkViews(2);
        await user.click(screen.getByRole("button", { name: "Ouvrir le compte " + code }));
        sheet = accountSheet();
        await user.click(sheet.getByRole("button", { name: "Assistance pour ce compte" }));
      }
      expect(await sheet.findByText(new RegExp("rubrique appliquée " + targetFor(action)))).toBeVisible();
      expect(sheet.getByText("Affectation actuelle").parentElement).toHaveTextContent(targetFor(action));
      expect(sheet.getByLabelText("Cible", { exact: true })).toHaveValue("DRAFT");
      if (action === "ACCEPT") await checkViews(1);
      if (action === "ACCEPT") {
        // Reopen the first receipt, then let its older five reads finish after the second decision.
        await user.click(screen.getByRole("button", { name: "Ouvrir le compte 1100" }));
        holdNextMapping = true;
        await user.click(screen.getByRole("button", { name: "Ouvrir le compte 1000" }));
        await held;
      }
    }
    expect(requests.filter(request => request === "GET " + base)).toHaveLength(1);
    expect(requests.filter(request => request.startsWith("POST "))).toHaveLength(2);
  } finally {
    finishPosting();
    release();
    view.unmount();
    router.dispose();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
}, 20000);

const READY_MAPPING_SUGGESTIONS: MappingSuggestionsReadModel = {
  state: "READY",
  closingFolderId: CLOSING_FOLDER_ID,
  latestImportVersion: 3,
  taxonomyVersion: 2,
  suggestions: [
    {
      accountCode: "1000",
      accountLabel: "Bank CHF",
      suggestedTargetCode: "BS.ASSET.CASH_AND_EQUIVALENTS",
      confidence: 0.82,
      riskLevel: "MEDIUM",
      rationale: "Account label and target taxonomy are consistent with cash.",
      evidence: [
        {
          type: "ACCOUNT_LABEL",
          ref: "balance_import_line:1000",
          snippet: "Bank CHF"
        },
        {
          type: "TARGET_TAXONOMY",
          ref: "manual-mapping-targets-v2:BS.ASSET.CASH_AND_EQUIVALENTS",
          snippet: "Cash and cash equivalents"
        }
      ],
      requiresHumanReview: true,
      schemaVersion: "mapping-suggestion-v1",
      promptVersion: "not_applicable_for_stub",
      modelVersion: "not_applicable_for_stub",
      suggestionFingerprint: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    }
  ],
  errors: []
};

const REFRESHED_MAPPING_SUGGESTIONS: MappingSuggestionsReadModel = {
  ...READY_MAPPING_SUGGESTIONS,
  suggestions: []
};

const READY_MAPPING_SUGGESTIONS_V2: MappingSuggestionsV2ReadModel = {
  schemaVersion: "mapping-suggestion-v2",
  closingFolderId: CLOSING_FOLDER_ID,
  latestImportVersion: 3,
  taxonomyVersion: 2,
  taxonomyHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  items: [
    {
      schemaVersion: "mapping-suggestion-v2",
      outcome: "SUGGESTION",
      scope: "ACCOUNT",
      accountCode: "1000",
      accountLabel: "Bank CHF",
      targetCode: "BS.ASSET.CASH_AND_EQUIVALENTS",
      explanationCode: "TARGET_SUPPORTED_BY_CANDIDATE_EVIDENCE",
      evidenceCodes: ["ACCOUNT_LABEL", "TARGET_TAXONOMY"],
      requiresHumanReview: true,
      suggestionFingerprint:
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    }
  ]
};

const OUTCOMES_MAPPING_SUGGESTIONS_V2: MappingSuggestionsV2ReadModel = {
  ...READY_MAPPING_SUGGESTIONS_V2,
  items: [
    READY_MAPPING_SUGGESTIONS_V2.items[0],
    {
      schemaVersion: "mapping-suggestion-v2",
      outcome: "ABSTENTION",
      scope: "ACCOUNT",
      accountCode: "4700",
      accountLabel: "Synthetic operating expenses",
      abstentionReasonCode: "INSUFFICIENT_EVIDENCE",
      evidenceCodes: ["ACCOUNT_LABEL"]
    },
    {
      schemaVersion: "mapping-suggestion-v2",
      outcome: "POLICY_BLOCK",
      scope: "REQUEST",
      policyBlockCode: "OUTSIDE_ALLOWLIST_OR_PROVENANCE"
    },
    {
      schemaVersion: "mapping-suggestion-v2",
      outcome: "PRECONDITION_BLOCK",
      scope: "REQUEST",
      preconditionBlockCode: "STALE_IMPORT"
    },
    {
      schemaVersion: "mapping-suggestion-v2",
      outcome: "PRECONDITION_BLOCK",
      scope: "ACCOUNT",
      accountCode: "2800",
      accountLabel: "Synthetic retained earnings",
      preconditionBlockCode: "ACCOUNT_ALREADY_AFFECTED"
    },
    {
      schemaVersion: "mapping-suggestion-v2",
      outcome: "TECHNICAL_DEGRADATION",
      scope: "REQUEST",
      degradationCode: "TIMEOUT"
    },
    {
      schemaVersion: "mapping-suggestion-v2",
      outcome: "TECHNICAL_DEGRADATION",
      scope: "BATCH",
      degradationCode: "UNAVAILABLE"
    },
    {
      schemaVersion: "mapping-suggestion-v2",
      outcome: "TECHNICAL_DEGRADATION",
      scope: "ACCOUNT",
      accountCode: "9999",
      accountLabel: "Synthetic local input",
      degradationCode: "LOCAL_INPUT_INVALID"
    }
  ]
};

const SELECTABLE_TARGETS = [
  {
    code: "BS.ASSET.CASH_AND_EQUIVALENTS",
    label: "Cash and cash equivalents",
    selectable: true
  },
  {
    code: "BS.ASSET.TRADE_RECEIVABLES",
    label: "Trade receivables",
    selectable: true
  },
  {
    code: "BS.ASSET.CURRENT_SECTION",
    label: "Current assets",
    selectable: false
  }
];

function jsonResponse(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function renderPanel({
  onManualMappingMutationConfirmed
}: {
  onManualMappingMutationConfirmed?: () => Promise<void> | void;
} = {}) {
  return render(
    <AiMappingSuggestionsPanel
      activeTenant={{...ACTIVE_TENANT}}
      closingFolderId={CLOSING_FOLDER_ID}
      selectableTargets={SELECTABLE_TARGETS}
      onManualMappingMutationConfirmed={onManualMappingMutationConfirmed}
    />
  );
}

function enableMappingSuggestionsV2LocalSimulation() {
  vi.stubEnv("DEV", true);
  vi.stubEnv("VITE_RITOMER_MAPPING_SUGGESTIONS_V2_LOCAL_SIMULATION", "true");
}

function readModelForState(
  state: MappingSuggestionsReadModel["state"],
  overrides: Partial<MappingSuggestionsReadModel> = {}
): MappingSuggestionsReadModel {
  return {
    ...READY_MAPPING_SUGGESTIONS,
    state,
    suggestions:
      state === "READY" || state === "PARTIAL" || state === "ARCHIVED_READ_ONLY"
        ? READY_MAPPING_SUGGESTIONS.suggestions
        : [],
    errors: [],
    ...overrides
  };
}

function stubRandomUUID(...values: string[]) {
  const randomUUID = vi.fn();

  values.forEach((value) => {
    randomUUID.mockReturnValueOnce(value);
  });
  vi.stubGlobal("crypto", {
    ...globalThis.crypto,
    randomUUID
  });

  return randomUUID;
}

function getSuggestionCard() {
  return screen.getByLabelText("suggestion mapping 1000 a revoir");
}

function getAcceptButton() {
  return within(getSuggestionCard()).getByRole("button", { name: "Appliquer la proposition" });
}

function getCorrectButton() {
  return within(getSuggestionCard()).getByRole("button", {
    name: "Appliquer la cible corrigée"
  });
}

function getRejectButton() {
  return within(getSuggestionCard()).getByRole("button", { name: "Rejeter la proposition" });
}

function getCorrectionSelect() {
  return within(getSuggestionCard()).getByLabelText(
    "Corriger avec une autre cible"
  ) as HTMLSelectElement;
}

function getReviewComment() {
  return within(getSuggestionCard()).getByLabelText(
    "Commentaire de revue"
  ) as HTMLTextAreaElement;
}

function getRequestHeaders(fetchMock: ReturnType<typeof vi.fn>, index: number) {
  return ((fetchMock.mock.calls[index]?.[1] as RequestInit | undefined)?.headers ?? {}) as Record<
    string,
    string
  >;
}

function getRequestBody(fetchMock: ReturnType<typeof vi.fn>, index: number) {
  return JSON.parse(String((fetchMock.mock.calls[index]?.[1] as RequestInit).body));
}

function getRequestPaths(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map((call) => String(call[0]));
}

function expectNoProviderJargon(container: HTMLElement) {
  expect(container).not.toHaveTextContent(/provider/i);
  expect(container).not.toHaveTextContent(/no-provider/i);
}

function expectNoRawV2OutcomeLabels(container: HTMLElement) {
  for (const rawOutcome of [
    "SUGGESTION",
    "ABSTENTION",
    "PRECONDITION_BLOCK",
    "POLICY_BLOCK",
    "TECHNICAL_DEGRADATION"
  ]) {
    expect(container).not.toHaveTextContent(rawOutcome);
  }
}

function expectOutcomeSummaryCount(label: string, count: number) {
  const outcomeSummary = screen.getByLabelText("résumé local de la simulation");
  const matchingLabels = within(outcomeSummary).getAllByText(label);

  expect(
    matchingLabels.some((label) => label.parentElement?.textContent?.includes(String(count)))
  ).toBe(true);
}

describe("AiMappingSuggestionsPanel", () => {
  it.each([
    ["suggestion", "OPENAI_EU", "OpenAI Europe"], ["abstention", "SIMULATOR", "simulateur local"],
    ["suggestion", "OPENAI_GLOBAL", "OpenAI Global"], ["abstention", "OPENAI_GLOBAL", "OpenAI Global"]
  ] as const)("renders %s from %s after a single explicit request", async (outcome, source, label) => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_RITOMER_MAPPING_LOCAL_INFERENCE", "true");
    const folder = "00480000-0000-4000-8000-000000000004";
    const item = outcome === "suggestion" ? READY_MAPPING_SUGGESTIONS_V2.items[0] : {
      schemaVersion: "mapping-suggestion-v2", outcome: "ABSTENTION", scope: "ACCOUNT",
      accountCode: "1000", accountLabel: "Local Bank CHF", evidenceCodes: ["ACCOUNT_LABEL"],
      abstentionReasonCode: "INSUFFICIENT_EVIDENCE"
    };
    const res = jsonResponse(200, { ...READY_MAPPING_SUGGESTIONS_V2, closingFolderId: folder, items: [item] });
    const trialId = "2998ca79-6713-456c-9faa-6a398b0cb68a";
    res.headers.set("X-Ritomer-Inference-Source", source);
    res.headers.set("X-Ritomer-Trial-Id", trialId);
    const fetcher = vi.fn().mockResolvedValue(res);
    vi.stubGlobal("fetch", fetcher);
    render(<AiMappingSuggestionsPanel activeTenant={ACTIVE_TENANT} closingFolderId={folder} selectableTargets={SELECTABLE_TARGETS} />);
    expect(fetcher).not.toHaveBeenCalled();
    await userEvent.dblClick(screen.getByRole("button", {name: "Demander une suggestion"}));
    const visibleResult = outcome === "suggestion"
      ? "Proposition à vérifier"
      : "Les preuves disponibles ne suffisent pas pour proposer une rubrique.";
    expect(await screen.findByText(visibleResult)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(label))).toHaveTextContent(trialId);
    expect(screen.queryByText("résultat local")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(outcome === "suggestion" ? 2 : 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", {name: "Affecter manuellement"})).toBeInTheDocument();
  });

  it.each([
    { item: OUTCOMES_MAPPING_SUGGESTIONS_V2.items[2], sent: false, message: "Cette demande n'est pas eligible a l'affectation assistee." },
    { item: OUTCOMES_MAPPING_SUGGESTIONS_V2.items[3], sent: false, message: "Affectation assistee indisponible sur une balance obsolete." },
    { item: { ...OUTCOMES_MAPPING_SUGGESTIONS_V2.items[4], accountCode: "1000" }, sent: true, message: "Affectation manuelle conservee." }
  ])("keeps a blocked POST independent of its transport ($message)", async ({ item, sent, message }) => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_RITOMER_MAPPING_LOCAL_INFERENCE", "true");
    const folder = "00480000-0000-4000-8000-000000000004";
    const res = jsonResponse(200, { ...READY_MAPPING_SUGGESTIONS_V2, closingFolderId: folder, items: [item] });
    const trialId = "2998ca79-6713-456c-9faa-6a398b0cb68a";
    if (sent) {
      res.headers.set("X-Ritomer-Inference-Source", "OPENAI_EU");
      res.headers.set("X-Ritomer-Trial-Id", trialId);
    }
    vi.mocked(global.fetch).mockResolvedValueOnce(res);
    render(<AiMappingSuggestionsPanel activeTenant={ACTIVE_TENANT} closingFolderId={folder} />);
    await userEvent.click(screen.getByRole("button", { name: "Demander une suggestion" }));
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.getByRole("link", { name: "Affecter manuellement" })).toBeVisible();
    expect(screen.queryByText(/simulation locale|Source :/i)).toBeNull();
    expect(screen.queryByLabelText(/simulation locale/i)).toBeNull();
    if (sent) expect(screen.getByText(/Tentative vers OpenAI Europe/)).toHaveTextContent(trialId);
    else expect(screen.queryByText(/Tentative vers|OpenAI Europe/)).toBeNull();
  });

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("keeps the v1 panel and never calls v2 when the local simulation flag is absent or false", async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS));

    const firstRender = renderPanel();

    expect(await screen.findByLabelText("suggestion mapping 1000 a revoir")).toBeInTheDocument();
    firstRender.unmount();

    vi.stubEnv("VITE_RITOMER_MAPPING_SUGGESTIONS_V2_LOCAL_SIMULATION", "false");
    renderPanel();

    expect(await screen.findByLabelText("suggestion mapping 1000 a revoir")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/closing-folders/${CLOSING_FOLDER_ID}/mappings/suggestions`
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `/api/closing-folders/${CLOSING_FOLDER_ID}/mappings/suggestions`
    );
    expect(
      getRequestPaths(fetchMock).some((path) => path.endsWith("/mappings/suggestions-v2"))
    ).toBe(false);
  });

  it("keeps the v1 panel and never calls v2 when the flag is true outside DEV", async () => {
    const fetchMock = vi.mocked(global.fetch);
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_RITOMER_MAPPING_SUGGESTIONS_V2_LOCAL_SIMULATION", "true");
    fetchMock.mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS));

    renderPanel();

    expect(await screen.findByLabelText("suggestion mapping 1000 a revoir")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/closing-folders/${CLOSING_FOLDER_ID}/mappings/suggestions`
    );
    expect(
      getRequestPaths(fetchMock).some((path) => path.endsWith("/mappings/suggestions-v2"))
    ).toBe(false);
  });

  it("uses v2 only in DEV with the explicit local simulation flag and renders no decision controls", async () => {
    const fetchMock = vi.mocked(global.fetch);
    enableMappingSuggestionsV2LocalSimulation();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS_V2));

    const { container } = renderPanel();

    expect(
      await screen.findByText("Simulation locale — aucune IA externe active.")
    ).toBeInTheDocument();
    expect(screen.getByText(/Simulation locale non autoritative/)).toBeInTheDocument();
    expect(screen.getByText(/Pas un jeu de reference valide/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/closing-folders/${CLOSING_FOLDER_ID}/mappings/suggestions-v2`
    );
    expect(
      getRequestPaths(fetchMock).some((path) => path.endsWith("/mappings/suggestions"))
    ).toBe(false);
    expect(screen.getAllByText("Proposition à vérifier").length).toBeGreaterThan(0);
    expect(screen.getByText("Cash and cash equivalents")).toBeInTheDocument();
    expect(screen.getByText("Preuves metier")).toBeInTheDocument();
    expect(screen.getByText("Résumé local de la simulation")).toBeInTheDocument();
    expectOutcomeSummaryCount("Propositions à vérifier", 1);
    expectOutcomeSummaryCount("Sans proposition", 0);
    expectOutcomeSummaryCount("Affectations manuelles", 0);
    expectOutcomeSummaryCount("Hors périmètre", 0);
    expectOutcomeSummaryCount("Indisponibles", 0);
    expect(screen.queryByRole("button", { name: "Appliquer la proposition" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Appliquer la cible corrigée" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rejeter la proposition" })).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent(/confidence/i);
    expect(container).not.toHaveTextContent("82 %");
    expectNoRawV2OutcomeLabels(container);
    expectNoProviderJargon(container);
  });

  it("renders v2 outcomes and scopes with business wording, manual links, and no raw technical codes", async () => {
    const fetchMock = vi.mocked(global.fetch);
    enableMappingSuggestionsV2LocalSimulation();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, OUTCOMES_MAPPING_SUGGESTIONS_V2));

    const { container } = renderPanel();

    expect((await screen.findAllByText("Proposition à vérifier")).length).toBeGreaterThan(0);
    expect(screen.getByText("Résumé local de la simulation")).toBeInTheDocument();
    expectOutcomeSummaryCount("Propositions à vérifier", 1);
    expectOutcomeSummaryCount("Sans proposition", 1);
    expectOutcomeSummaryCount("Affectations manuelles", 2);
    expectOutcomeSummaryCount("Hors périmètre", 1);
    expectOutcomeSummaryCount("Indisponibles", 3);
    expect(screen.getAllByText("Proposition à vérifier").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Aucune proposition").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Affectation manuelle à utiliser").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Hors périmètre local").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Simulation indisponible").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Les preuves disponibles ne suffisent pas pour proposer une rubrique.")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Cette demande n'est pas eligible a l'affectation assistee locale. L'affectation manuelle reste disponible."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "La balance courante doit etre verifiee avant la simulation locale. L'affectation manuelle reste disponible."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Compte deja affecte manuellement. La simulation ne decide rien; l'affectation manuelle reste l'action metier."
      )
    ).toBeInTheDocument();
    expect(screen.getAllByText("Simulation locale indisponible. L’affectation manuelle reste disponible.").length).toBeGreaterThan(0);

    const manualLinks = screen.getAllByRole("link", { name: "Affecter manuellement" });
    expect(manualLinks.length).toBeGreaterThan(0);
    for (const link of manualLinks) {
      expect(link).toHaveAttribute("href", "#manual-mapping-table-title");
    }

    expect(screen.queryByRole("button", { name: "Appliquer la proposition" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Appliquer la cible corrigée" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rejeter la proposition" })).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent("INSUFFICIENT_EVIDENCE");
    expect(container).not.toHaveTextContent("TIMEOUT");
    expect(container).not.toHaveTextContent("UNAVAILABLE");
    expect(container).not.toHaveTextContent("ACCOUNT_LABEL");
    expect(container).not.toHaveTextContent("TARGET_TAXONOMY");
    expectNoRawV2OutcomeLabels(container);
    expectNoProviderJargon(container);
  });

  it("keeps policy block request-scope global without account or accounting context", async () => {
    const fetchMock = vi.mocked(global.fetch);
    enableMappingSuggestionsV2LocalSimulation();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        ...READY_MAPPING_SUGGESTIONS_V2,
        items: [
          {
            schemaVersion: "mapping-suggestion-v2",
            outcome: "POLICY_BLOCK",
            scope: "REQUEST",
            policyBlockCode: "CROSS_TENANT_REQUEST"
          }
        ]
      })
    );

    const { container } = renderPanel();

    expect((await screen.findAllByText("Hors périmètre local")).length).toBeGreaterThan(0);
    expect(container).not.toHaveTextContent("Bank CHF");
    expect(container).not.toHaveTextContent("Cash and cash equivalents");
    expect(container).not.toHaveTextContent("1000");
  });

  it("fails closed without inventing a target label when a v2 target is not locally selectable", async () => {
    const fetchMock = vi.mocked(global.fetch);
    enableMappingSuggestionsV2LocalSimulation();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        ...READY_MAPPING_SUGGESTIONS_V2,
        items: [
          {
            ...READY_MAPPING_SUGGESTIONS_V2.items[0],
            targetCode: "BS.ASSET.UNKNOWN_TARGET"
          }
        ]
      })
    );

    const { container } = renderPanel();

    expect(
      await screen.findByText("Rubrique cible indisponible localement. L’affectation manuelle reste disponible.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Affecter manuellement" })).toHaveAttribute(
      "href",
      "#manual-mapping-table-title"
    );
    expect(container).not.toHaveTextContent("BS.ASSET.UNKNOWN_TARGET");
    expect(container).not.toHaveTextContent("Unknown");
    expect(screen.queryByRole("button", { name: "Appliquer la proposition" })).not.toBeInTheDocument();
  });

  it("renders the v2 fail-closed message for unavailable and invalid payload states without raw backend details", async () => {
    const fetchMock = vi.mocked(global.fetch);
    enableMappingSuggestionsV2LocalSimulation();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { items: [], backendCode: "SCHEMA_INVALID" }));

    const { container } = renderPanel();

    expect(
      await screen.findByText("Simulation locale indisponible. L’affectation manuelle reste disponible.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Affecter manuellement" })).toHaveAttribute(
      "href",
      "#manual-mapping-table-title"
    );
    expect(container).not.toHaveTextContent("SCHEMA_INVALID");
    expect(container).not.toHaveTextContent("backendCode");
    expectNoProviderJargon(container);
  });

  it("renders an explicit v2 empty state with the local simulation posture", async () => {
    const fetchMock = vi.mocked(global.fetch);
    enableMappingSuggestionsV2LocalSimulation();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        ...READY_MAPPING_SUGGESTIONS_V2,
        items: []
      })
    );

    renderPanel();

    expect(
      await screen.findByText("Simulation locale — aucune IA externe active.")
    ).toBeInTheDocument();
    expect(screen.getByText("Aucun resultat local")).toBeInTheDocument();
    expect(
      screen.getByText("Le mapping manuel reste disponible pour affecter les comptes.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Affecter manuellement" })).toHaveAttribute(
      "href",
      "#manual-mapping-table-title"
    );
    expectOutcomeSummaryCount("Propositions à vérifier", 0);
    expectOutcomeSummaryCount("Sans proposition", 0);
    expectOutcomeSummaryCount("Affectations manuelles", 0);
    expectOutcomeSummaryCount("Hors périmètre", 0);
    expectOutcomeSummaryCount("Indisponibles", 0);
  });

  it("does not fall back to v1 when the v2 local simulation fails", async () => {
    const fetchMock = vi.mocked(global.fetch);
    enableMappingSuggestionsV2LocalSimulation();
    fetchMock.mockResolvedValueOnce(jsonResponse(500, {}));

    renderPanel();

    expect(
      await screen.findByText("Simulation locale indisponible. L’affectation manuelle reste disponible.")
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/closing-folders/${CLOSING_FOLDER_ID}/mappings/suggestions-v2`
    );
    expect(
      getRequestPaths(fetchMock).some((path) => path.endsWith("/mappings/suggestions"))
    ).toBe(false);
  });

  it("keeps v2 read-only with no POST fetch and no browser storage writes", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const storageSetItem = vi.spyOn(Storage.prototype, "setItem");
    const storageGetItem = vi.spyOn(Storage.prototype, "getItem");
    enableMappingSuggestionsV2LocalSimulation();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, OUTCOMES_MAPPING_SUGGESTIONS_V2));

    renderPanel();

    expect(
      await screen.findByText("Simulation locale — aucune IA externe active.")
    ).toBeInTheDocument();
    for (const call of fetchMock.mock.calls) {
      const init = call[1] as RequestInit | undefined;
      expect(init?.method).toBe("GET");
      expect(init?.body).toBeUndefined();
    }
    expect(getRequestPaths(fetchMock).some((path) => path.includes("/decision"))).toBe(false);
    expect(storageSetItem).not.toHaveBeenCalled();
    expect(storageGetItem).not.toHaveBeenCalled();
  });

  it("shows loading and HTTP/network error states", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));

    const loadingRender = renderPanel();
    expect(screen.getByText("Chargement des suggestions de mapping.")).toBeInTheDocument();
    loadingRender.unmount();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse(500, {})));
    renderPanel();
    expect(
      await screen.findByText("Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.")
    ).toBeInTheDocument();

    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("network")));
    renderPanel();
    expect(
      await screen.findByText("Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.")
    ).toBeInTheDocument();
  });

  it.each([
    [
      "DISABLED",
      "Suggestions desactivees pour cette demo locale. Aucune suggestion n'est generee. Continuez avec le mapping manuel."
    ],
    [
      "NO_IMPORT",
      "Import balance requis avant une aide de mapping. Le mapping manuel reste disponible."
    ],
    ["PARTIAL", "Suggestions partielles a revoir. Le mapping manuel reste la reference."],
    [
      "ARCHIVED_READ_ONLY",
      "Dossier archive : suggestions consultables uniquement. Aucune decision automatique."
    ],
    [
      "UNAVAILABLE",
      "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable."
    ],
    [
      "TIMEOUT",
      "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable."
    ],
    [
      "INVALID_MODEL_OUTPUT",
      "Suggestions non exploitables pour le moment. Le mapping manuel reste utilisable."
    ],
    [
      "INSUFFICIENT_EVIDENCE",
      "Preuves insuffisantes pour preparer des suggestions. Continuez avec le mapping manuel."
    ]
  ] as const)("renders %s read-model state", async (state, expectedText) => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, readModelForState(state)));

    const { container } = renderPanel();

    expect(await screen.findByText(expectedText)).toBeInTheDocument();
    expect(screen.getByText("Suggestions de mapping a revoir")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Aucune IA reelle n'est active. Aucun service IA externe n'est appele. Le mapping manuel reste la reference."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("Revue humaine obligatoire. Aucune decision automatique.")
    ).toBeInTheDocument();
    expect(container).not.toHaveTextContent(state);
    expectNoProviderJargon(container);
  });

  it("renders the disabled state without raw backend status or English message", async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, readModelForState("DISABLED", {
        errors: [
          {
            code: "AI_MAPPING_SUGGESTIONS_DISABLED",
            message: "Mapping suggestions are disabled."
          }
        ]
      }))
    );

    const { container } = renderPanel();

    expect(
      await screen.findByText(
        "Suggestions desactivees pour cette demo locale. Aucune suggestion n'est generee. Continuez avec le mapping manuel."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("Suggestions desactivees pour cette demo locale. Continuez avec le mapping manuel.")
    ).toBeInTheDocument();
    expect(container).not.toHaveTextContent("DISABLED");
    expect(container).not.toHaveTextContent("AI_MAPPING_SUGGESTIONS_DISABLED");
    expect(container).not.toHaveTextContent("Mapping suggestions are disabled.");
    expectNoProviderJargon(container);
  });

  it("renders READY with visible suggestion details and evidence", async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS));

    const { container } = renderPanel();

    const card = await screen.findByLabelText("suggestion mapping 1000 a revoir");
    expect(within(card).getByText("compte")).toBeInTheDocument();
    expect(within(card).getByText("1000")).toBeInTheDocument();
    expect(within(card).getByText("libelle compte")).toBeInTheDocument();
    expect(within(card).getAllByText("Bank CHF")).toHaveLength(2);
    expect(within(card).getByText("cible suggeree")).toBeInTheDocument();
    expect(within(card).getByText("BS.ASSET.CASH_AND_EQUIVALENTS")).toBeInTheDocument();
    expect(within(card).getByText("82 % · valeur du simulateur")).toBeInTheDocument();
    expect(within(card).getAllByText("obligatoire").length).toBeGreaterThan(0);
    expect(within(card).getByText("Raison de suggestion")).toBeInTheDocument();
    expect(
      within(card).getByText(
        "Account label and target taxonomy are consistent with cash."
      )
    ).toBeInTheDocument();
    expect(within(card).getByText("Preuves")).toBeInTheDocument();
    expect(within(card).getByText("Libelle du compte")).toBeInTheDocument();
    expect(within(card).getByText("ligne de balance 1000")).toBeInTheDocument();
    expect(within(card).getByText("Taxonomie de mapping")).toBeInTheDocument();
    expect(within(card).getByText("cible BS.ASSET.CASH_AND_EQUIVALENTS")).toBeInTheDocument();
    expect(within(card).getAllByText("Cash and cash equivalents").length).toBeGreaterThan(0);
    expect(container).toHaveTextContent("Preuves");
    expect(container).not.toHaveTextContent("MEDIUM");
    expect(container).not.toHaveTextContent("ACCOUNT_LABEL");
    expect(container).not.toHaveTextContent("TARGET_TAXONOMY");
    expect(container).toHaveTextContent("Account label and target taxonomy are consistent with cash.");
    expect(container).not.toHaveTextContent("schemaVersion");
    expect(container).not.toHaveTextContent("promptVersion");
    expect(container).not.toHaveTextContent("modelVersion");
    expectNoProviderJargon(container);

    const evidenceHeading = within(card).getByText("Preuves");
    const acceptButton = within(card).getByRole("button", { name: "Appliquer la proposition" });
    expect(Boolean(evidenceHeading.compareDocumentPosition(acceptButton) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it("renders READY with no suggestions as an empty read-only state", async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, readModelForState("READY", { suggestions: [] }))
    );

    renderPanel();

    expect(
      await screen.findByText("Suggestions pretes pour revue humaine. Aucune decision automatique.")
    ).toBeInTheDocument();
    expect(screen.getByText("Aucune suggestion a revoir")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Aucune suggestion n'est generee. Le mapping manuel reste disponible et fait reference pour cette demo."
      )
    ).toBeInTheDocument();
  });

  it("shows backend read-model messages as user-facing review points", async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        ...readModelForState("PARTIAL"),
        errors: [
          {
            code: "PARTIAL_SUGGESTIONS",
            message: "One account has no sufficient evidence."
          }
        ]
      })
    );

    const { container } = renderPanel();

    expect(await screen.findByText("Points de revue")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Certaines lignes n'ont pas assez de preuves pour une suggestion. Revoyez-les dans le mapping manuel."
      )
    ).toBeInTheDocument();
    expect(container).not.toHaveTextContent("PARTIAL_SUGGESTIONS");
    expect(container).not.toHaveTextContent("One account has no sufficient evidence.");
  });

  it("exposes only unit human decision controls and does not write browser storage", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const storageSetItem = vi.spyOn(Storage.prototype, "setItem");
    const storageGetItem = vi.spyOn(Storage.prototype, "getItem");
    fetchMock.mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS));

    const { container } = renderPanel();
    await screen.findByLabelText("suggestion mapping 1000 a revoir");

    expect(screen.getByRole("button", { name: "Appliquer la proposition" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Appliquer la cible corrigée" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rejeter la proposition" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /bulk/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent("/mappings/suggestions/");
    expect(container).not.toHaveTextContent("Auto-" + "appl" + "y");
    expect(container).not.toHaveTextContent("Apply " + "automatically");
    expect(container).not.toHaveTextContent("AI-" + "approved");
    expect(container).not.toHaveTextContent("AI " + "validated");
    expect(storageSetItem).not.toHaveBeenCalled();
    expect(storageGetItem).not.toHaveBeenCalled();
  });

  it("sends ACCEPT only after a human click and refreshes suggestions after backend success", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const randomUUID = stubRandomUUID("accept-key-1");
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          decision: "ACCEPT",
          accountCode: "1000",
          resultKind: "MANUAL_MAPPING_CREATED",
          appliedMapping: {
            accountCode: "1000",
            targetCode: "BS.ASSET.CASH_AND_EQUIVALENTS"
          }
        })
      )
      .mockResolvedValueOnce(jsonResponse(200, REFRESHED_MAPPING_SUGGESTIONS));

    renderPanel();
    await screen.findByLabelText("suggestion mapping 1000 a revoir");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(randomUUID).not.toHaveBeenCalled();

    await user.click(getAcceptButton());

    expect(
      await screen.findByText(/Decision humaine enregistree : accepter/)
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(randomUUID).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `/api/closing-folders/${CLOSING_FOLDER_ID}/mappings/suggestions/1000/decision`
    );
    expect(getRequestHeaders(fetchMock, 1)["Idempotency-Key"]).toBe("accept-key-1");
    expect(getRequestBody(fetchMock, 1)).toEqual({
      decision: "ACCEPT",
      latestImportVersion: 3,
      suggestionFingerprint:
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      targetCode: "BS.ASSET.CASH_AND_EQUIVALENTS"
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      `/api/closing-folders/${CLOSING_FOLDER_ID}/mappings/suggestions`
    );
  });

  it("keeps the previous suggestions visible and warns when the post-decision suggestions refresh fails", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const user = userEvent.setup();
    stubRandomUUID("reject-refresh-failure-key-1");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          decision: "REJECT",
          accountCode: "1000",
          resultKind: "REJECT_RECORDED",
          appliedMapping: null
        })
      )
      .mockResolvedValueOnce(jsonResponse(500, {}));

    renderPanel();
    await screen.findByLabelText("suggestion mapping 1000 a revoir");

    await user.click(getRejectButton());

    expect(
      await screen.findByText(/Decision humaine enregistree : rejeter/)
    ).toBeInTheDocument();
    expect(screen.getByText("rafraichissement suggestions impossible")).toBeInTheDocument();
    expect(screen.getByLabelText("suggestion mapping 1000 a revoir")).toBeInTheDocument();
  });

  it("runs the manual mapping refresh callback only when the decision result applied mapping", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const user = userEvent.setup();
    const onManualMappingMutationConfirmed = vi.fn();
    stubRandomUUID("noop-key-1", "created-key-1");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          decision: "ACCEPT",
          accountCode: "1000",
          resultKind: "MANUAL_MAPPING_NOOP",
          appliedMapping: null
        })
      )
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          decision: "ACCEPT",
          accountCode: "1000",
          resultKind: "MANUAL_MAPPING_CREATED",
          appliedMapping: {
            accountCode: "1000",
            targetCode: "BS.ASSET.CASH_AND_EQUIVALENTS"
          }
        })
      )
      .mockResolvedValueOnce(jsonResponse(200, REFRESHED_MAPPING_SUGGESTIONS));

    renderPanel({ onManualMappingMutationConfirmed });
    await screen.findByLabelText("suggestion mapping 1000 a revoir");

    await user.click(getAcceptButton());
    expect(
      await screen.findByText(/Aucun changement de mapping manuel necessaire/)
    ).toBeInTheDocument();
    expect(onManualMappingMutationConfirmed).not.toHaveBeenCalled();

    await user.click(getAcceptButton());
    expect(
      await screen.findByText(/Mapping manuel cree apres validation humaine/)
    ).toBeInTheDocument();
    expect(onManualMappingMutationConfirmed).toHaveBeenCalledTimes(1);
  });

  it("keeps CORRECT accessible, blocks the suggested target, and sends another selectable target", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const user = userEvent.setup();
    stubRandomUUID("correct-key-1");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          decision: "CORRECT",
          accountCode: "1000",
          resultKind: "MANUAL_MAPPING_UPDATED",
          appliedMapping: {
            accountCode: "1000",
            targetCode: "BS.ASSET.TRADE_RECEIVABLES"
          }
        })
      )
      .mockResolvedValueOnce(jsonResponse(200, REFRESHED_MAPPING_SUGGESTIONS));

    renderPanel();
    await screen.findByLabelText("suggestion mapping 1000 a revoir");

    expect(getCorrectionSelect()).toBeEnabled();
    expect(getCorrectButton()).toBeDisabled();

    await user.selectOptions(getCorrectionSelect(), "BS.ASSET.CASH_AND_EQUIVALENTS");
    expect(getCorrectButton()).toBeDisabled();
    expect(
      within(getSuggestionCard()).getByText(
        "La cible corrigee doit differer de la cible suggeree."
      )
    ).toBeInTheDocument();

    await user.selectOptions(getCorrectionSelect(), "BS.ASSET.TRADE_RECEIVABLES");
    expect(getCorrectButton()).toBeEnabled();
    await user.click(getCorrectButton());

    expect(
      await screen.findByText(/Decision humaine enregistree : corriger/)
    ).toBeInTheDocument();
    expect(getRequestBody(fetchMock, 1)).toEqual({
      decision: "CORRECT",
      latestImportVersion: 3,
      suggestionFingerprint:
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      targetCode: "BS.ASSET.TRADE_RECEIVABLES"
    });
  });

  it("sends REJECT without targetCode and records a human decision state", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const user = userEvent.setup();
    stubRandomUUID("reject-key-1");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          decision: "REJECT",
          accountCode: "1000",
          resultKind: "REJECT_RECORDED",
          appliedMapping: null
        })
      )
      .mockResolvedValueOnce(jsonResponse(200, REFRESHED_MAPPING_SUGGESTIONS));

    renderPanel();
    await screen.findByLabelText("suggestion mapping 1000 a revoir");

    await user.type(getReviewComment(), "  reject with evidence  ");
    await user.click(getRejectButton());

    expect(
      await screen.findByText(/Decision humaine enregistree : rejeter/)
    ).toBeInTheDocument();
    expect(getRequestBody(fetchMock, 1)).toEqual({
      decision: "REJECT",
      latestImportVersion: 3,
      suggestionFingerprint:
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      reviewComment: "reject with evidence"
    });
    expect(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body)).not.toContain(
      "targetCode"
    );
  });

  it("blocks double-submit while a decision is pending", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const user = userEvent.setup();
    stubRandomUUID("pending-key-1");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockImplementationOnce(() => new Promise<Response>(() => {}));

    renderPanel();
    await screen.findByLabelText("suggestion mapping 1000 a revoir");

    await user.click(getAcceptButton());
    await user.click(getAcceptButton());

    expect(await screen.findByText("Decision humaine en cours : accepter.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getAcceptButton()).toBeDisabled();
    expect(getCorrectButton()).toBeDisabled();
    expect(getRejectButton()).toBeDisabled();
  });

  it("restores a pending decision for the same session after the dossier is reopened during the POST",async()=>{
    const network=vi.mocked(global.fetch), user=userEvent.setup(), tenant={...ACTIVE_TENANT};
    let release!:(response:Response)=>void;
    const pending=new Promise<Response>(resolve=>{release=resolve;});
    const receipt={decision:"REJECT",accountCode:"1000",resultKind:"REJECT_RECORDED",appliedMapping:null};
    network.mockResolvedValueOnce(jsonResponse(200,READY_MAPPING_SUGGESTIONS)).mockReturnValueOnce(pending)
      .mockResolvedValueOnce(jsonResponse(200,READY_MAPPING_SUGGESTIONS)).mockResolvedValueOnce(jsonResponse(200,receipt))
      .mockResolvedValueOnce(jsonResponse(200,READY_MAPPING_SUGGESTIONS));
    const panel=<AiMappingSuggestionsPanel activeTenant={tenant} closingFolderId={CLOSING_FOLDER_ID} selectableTargets={SELECTABLE_TARGETS}/>;
    const first=render(panel);await screen.findByLabelText("suggestion mapping 1000 a revoir");
    await user.click(getRejectButton());first.unmount();
    render(panel);await screen.findByLabelText("suggestion mapping 1000 a revoir");
    expect(getRejectButton()).toBeDisabled();
    await user.click(screen.getByRole("button",{name:"Relire le résultat de la décision"}));
    await screen.findByText(/Reçu relu/);
    expect(getRequestHeaders(network,1)["Idempotency-Key"]).toBe(getRequestHeaders(network,3)["Idempotency-Key"]);
    expect(network.mock.calls.filter(c=>c[1]?.method==="POST")).toHaveLength(1);
    release(jsonResponse(200,receipt));
  });

  it("reads the actor's durable receipt before retrying an absent decision with its original intent",async()=>{
    const network=vi.mocked(global.fetch),user=userEvent.setup();
    stubRandomUUID("retry-key-1","retry-key-2");
    network.mockResolvedValueOnce(jsonResponse(200,READY_MAPPING_SUGGESTIONS)).mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(jsonResponse(404,{})).mockResolvedValueOnce(jsonResponse(200,{decision:"ACCEPT",accountCode:"1000",resultKind:"MANUAL_MAPPING_CREATED",appliedMapping:{accountCode:"1000",targetCode:"BS.ASSET.CASH_AND_EQUIVALENTS"}}))
      .mockResolvedValueOnce(jsonResponse(200,REFRESHED_MAPPING_SUGGESTIONS));
    renderPanel();await screen.findByLabelText("suggestion mapping 1000 a revoir");await user.type(getReviewComment(),"initial");await user.click(getAcceptButton());
    expect(getAcceptButton()).toBeDisabled();await user.click(await screen.findByRole("button",{name:"Relire le résultat de la décision"}));
    expect(getAcceptButton()).toBeDisabled();await user.click(await screen.findByRole("button",{name:"Reprendre la même demande"}));
    await screen.findByText(/Reçu relu/);
    expect(network.mock.calls[2]?.[1]?.method??"GET").toBe("GET");
    expect(getRequestHeaders(network,1)["Idempotency-Key"]).toBe(getRequestHeaders(network,3)["Idempotency-Key"]);
    expect(getRequestBody(network,3)).toEqual(getRequestBody(network,1));
  });

  it("shows the recorded rejection after a lost response without writing twice",async()=>{
    const network=vi.mocked(global.fetch),user=userEvent.setup();
    stubRandomUUID("reject-key-1");
    network.mockResolvedValueOnce(jsonResponse(200,READY_MAPPING_SUGGESTIONS)).mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(jsonResponse(200,{decision:"REJECT",accountCode:"1000",resultKind:"REJECT_RECORDED",appliedMapping:null}))
      .mockResolvedValueOnce(jsonResponse(200,READY_MAPPING_SUGGESTIONS));
    renderPanel();await screen.findByLabelText("suggestion mapping 1000 a revoir");await user.click(getRejectButton());
    await user.click(await screen.findByRole("button",{name:"Relire le résultat de la décision"}));
    await screen.findByText(/Reçu relu/);expect(network.mock.calls.filter(c=>c[1]?.method==="POST")).toHaveLength(1);
  });

  it("shows 409 conflicts clearly", async () => {
    const fetchMock = vi.mocked(global.fetch);
    const user = userEvent.setup();
    stubRandomUUID("conflict-key-1");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, READY_MAPPING_SUGGESTIONS))
      .mockResolvedValueOnce(
        jsonResponse(409, {
          decision: "ACCEPT",
          accountCode: "1000",
          resultKind: "CONFLICT_FINGERPRINT_MISMATCH",
          appliedMapping: null
        })
      );

    renderPanel();
    await screen.findByLabelText("suggestion mapping 1000 a revoir");

    await user.click(getAcceptButton());

    expect(
      await screen.findByText("Suggestion modifiee depuis la derniere lecture")
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
