import {postingHistory,type PostedAdjustment,preparationBasis} from "../lib/api/adjustment-journal";
import {readReview} from "../lib/api/closing-review";
import {loadExportPacksShellState} from "../lib/api/exports";
import {mayLeaveWorkspace} from "./dossier-view-preferences";
import {usePortfolioDetails,PortfolioCells} from "./closing-portfolio";
import type { ReactNode } from "react";
import {createPortal} from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, createBrowserRouter, createMemoryRouter, useLocation, useNavigate, useParams, useBlocker } from "react-router-dom";
import { qualificationWindow } from "../lib/api/qualification-window";
import { AppShell } from "../components/workbench/app-shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  AiMappingSuggestionsPanel,
  type ManualMappingRefreshWarnings
} from "./ai-mapping-suggestions-panel";
import {
  BalanceImportHistoryPanel,
  type BalanceImportHistoryPanelState
} from "./balance-import-history-panel";
import { AdjustmentJournalPanel } from "./adjustment-journal-panel";
import { ManualMappingWorkspace,signedAccountBalance } from "./manual-mapping-workspace";
import { ImportPreviewPanel } from "./import-preview-panel";
import type { BalancePreview } from "../lib/api/import-balance";
import { ExportAuditPackPanel } from "./export-audit-pack-panel";
import { MinimalAnnexPanel } from "./minimal-annex-panel";
import { getReadableDocumentId } from "./workpapers-panel/model";
import { StatementSourcePanel, formatFinancialAmount, type SourceNavigation } from "./statement-source-panel";
import { useWorkspacePreferences } from "./dossier-view-preferences";
import { ClosingReviewConclusion } from "./closing-review-conclusion";
import { ClosingFolderSuccessorPanel, PriorMappingPanel } from "./closing-folder-successor-panel";
import { ClosingActivityPanel } from "./closing-activity-panel";
import { ClosingRevisionPanel } from "./closing-revision-panel";
import { ClosingReviewQueue, ReviewMappingFlags } from "./closing-review-queue";
import { WorkpapersPanel } from "./workpapers-panel";
import {
  loadClosingFolderShellState,
  loadClosingFoldersListState,
  type ClosingFolderListItem,
  type ClosingFolderSummary
} from "../lib/api/closing-folders";
import {
  loadControlsShellState,
  type ClosingControlsSummary,
  type ControlsShellState,
  type ControlStatus
} from "../lib/api/controls";
import {
  loadFinancialStatementsStructuredShellState,
  type FinancialStatementsStructuredShellState,
  type StructuredFinancialStatementsPreview
} from "../lib/api/financial-statements-structured";
import {
  loadFinancialSummaryShellState,
  type FinancialSummaryPreview,
  type FinancialSummaryShellState
} from "../lib/api/financial-summary";
import {
  loadWorkpapersShellState,
  type WorkpapersShellState
} from "../lib/api/workpapers";
import {
  loadBalanceImportDiffPreviousShellState,
  loadBalanceImportVersionsShellState,
  uploadBalanceImport,
  type BalanceImportDiffState,
  type BalanceImportVersionSummary,
  type BalanceImportValidationError
} from "../lib/api/import-balance";
import {
  applyMappingBatch,
  type BatchMappingCommand,
  type BatchMappingOutcome,
  deleteManualMapping,
  loadManualMappingShellState,
  upsertManualMapping,
  type ManualMappingProjection,
  type ManualMappingShellState
} from "../lib/api/manual-mapping";
import type {
  MeShellState,
  ActiveTenant,
  EffectiveRolesHint
} from "../lib/api/me";
import { captureSessionGuard } from "../lib/api/http";
import { createSessionCoordinator, safeReturnPath } from "../lib/api/session";
import { formatLocalDate } from "../lib/format/date";

type EntrypointListState =
  | { kind: "list_loading"; activeTenant: ActiveTenant }
  | { kind: "list_auth_required"; activeTenant: ActiveTenant }
  | { kind: "list_forbidden"; activeTenant: ActiveTenant }
  | { kind: "list_unavailable"; activeTenant: ActiveTenant }
  | { kind: "list_empty"; activeTenant: ActiveTenant }
  | {
      kind: "list_ready";
      activeTenant: ActiveTenant;
      closingFolders: ClosingFolderListItem[];
    };

type EntrypointRouteState =
  | { kind: "loading" }
  | { kind: "auth_required" }
  | { kind: "tenant_context_required" }
  | { kind: "profile_unavailable" }
  | EntrypointListState;

type ImportBalanceState =
  | { kind: "idle" }
  | { kind: "uploading"; requestId: number }
  | {
      kind: "success";
      requestId: number;
      version: number;
      rowCount: number;
      refreshWarnings: ImportRefreshWarnings;
    }
  | { kind: "bad_request"; message: string; errors: BalanceImportValidationError[] }
  | { kind: "auth_required" }
  | { kind: "forbidden" }
  | { kind: "not_found" }
  | { kind: "unconfirmed"; historyAvailable: boolean }
  | { kind: "preview_conflict" }
  | { kind: "conflict_archived" }
  | { kind: "server_error" }
  | { kind: "network_error" }
  | { kind: "timeout" }
  | { kind: "invalid_payload" }
  | { kind: "unexpected" };

type ManualMappingMutationState =
  | { kind: "idle" }
  | { kind: "put_submitting" }
  | { kind: "delete_submitting" }
  | {
      kind: "put_success";
      refreshWarnings: ManualMappingRefreshWarnings;
    }
  | {
      kind: "delete_success";
      refreshWarnings: ManualMappingRefreshWarnings;
    }
  | { kind: "bad_request_account_absent" }
  | { kind: "bad_request_target_invalid" }
  | { kind: "bad_request" }
  | { kind: "auth_required" }
  | { kind: "forbidden" }
  | { kind: "not_found" }
  | { kind: "conflict_archived" }
  | { kind: "conflict_import_required" }
  | { kind: "conflict_other" }
  | { kind: "server_error" }
  | { kind: "network_error" }
  | { kind: "timeout" }
  | { kind: "invalid_payload" }
  | { kind: "unexpected" };

type ClosingRouteState =
  | { kind: "loading" }
  | { kind: "auth_required" }
  | { kind: "tenant_context_required" }
  | { kind: "profile_unavailable" }
  | { kind: "closing_auth_required"; activeTenant: ActiveTenant }
  | { kind: "closing_forbidden"; activeTenant: ActiveTenant }
  | { kind: "closing_not_found"; activeTenant: ActiveTenant }
  | { kind: "closing_unavailable"; activeTenant: ActiveTenant }
  | { kind: "closing_tenant_mismatch"; activeTenant: ActiveTenant }
  | {
      kind: "closing_ready";
      activeTenant: ActiveTenant;
      effectiveRoles: EffectiveRolesHint;
      closingFolder: ClosingFolderSummary;
      controlsState: ControlsShellState;
      financialSummaryState: FinancialSummaryShellState;
      financialStatementsStructuredState: FinancialStatementsStructuredShellState;
      workpapersState: WorkpapersShellState;
      manualMappingState: ManualMappingShellState;
      manualMappingSelectedTargets: Record<string, string | undefined>;
      manualMappingMutationState: ManualMappingMutationState;
      manualMappingRefreshPending: boolean;
      workpapersPanelRefreshKey: number;
      mappingSuggestionsRefreshRequestId: number;
      mappingSuggestionsRefreshOwner: "import" | "manual_mapping" | null;
      minimalAnnexRefreshRequestId: number;
      importState: ImportBalanceState;
      balanceImportHistoryState: BalanceImportHistoryPanelState;
        };

type ClosingReadyState = Extract<ClosingRouteState, { kind: "closing_ready" }>;

type ImportRefreshWarnings = ManualMappingRefreshWarnings & {
  closingFailed?: boolean;
  importDiffFailed?: boolean;
  importHistoryFailed?: boolean;
  suggestionsFailed?: boolean;
};

type CockpitTone = "error" | "info" | "neutral" | "success" | "warning";

type CockpitBlocker = {
  detail: string;
  href: string;
  sectionLabel: string;
  title: string;
  tone: CockpitTone;
};

type CockpitModel = {
  blockers: CockpitBlocker[];
  closingFolder: ClosingFolderSummary;
  evidenceReview: string;
  nextAction: {
    detail: string;
    href: string;
    label: string;
  };
  previewExport: string;
  readySummary: string;
  status: {
    detail: string;
    label: string;
    tone: CockpitTone;
  };
  steps: CockpitStep[];
};

type CockpitStep = {
  detail: string;
  href: string;
  label: string;
  stateLabel: string;
  tone: CockpitTone;
};

type WorkbenchPanelId =
  | "overview"
  | "import"
  | "mapping"
  | "journal"
  | "controls"
  | "previews"
  | "evidence"
  | "export";

type WorkbenchPanelDefinition = {
  href: string;
  id: WorkbenchPanelId;
  label: string;
  panelId: string;
  tabId: string;
};

const workbenchPanels: WorkbenchPanelDefinition[] = [
  {
    href: "#vue-closing",
    id: "overview",
    label: "Synthèse",
    panelId: "workbench-panel-overview",
    tabId: "workbench-tab-overview"
  },
  {
    href: "#import-balance",
    id: "import",
    label: "Import",
    panelId: "workbench-panel-import",
    tabId: "workbench-tab-import"
  },
  {
    href: "#mapping",
    id: "mapping",
    label: "Mapping",
    panelId: "workbench-panel-mapping",
    tabId: "workbench-tab-mapping"
  },
  { href: "#bouclement", id: "journal", label: "Bouclement", panelId: "workbench-panel-journal", tabId: "workbench-tab-journal" },
  {
    href: "#controls",
    id: "controls",
    label: "Revue",
    panelId: "workbench-panel-controls",
    tabId: "workbench-tab-controls"
  },
  {
    href: "#previews",
    id: "previews",
    label: "États",
    panelId: "workbench-panel-previews",
    tabId: "workbench-tab-previews"
  },
  {
    href: "#evidence",
    id: "evidence",
    label: "Justifications",
    panelId: "workbench-panel-evidence",
    tabId: "workbench-tab-evidence"
  },
  {
    href: "#export-review",
    id: "export",
    label: "Export",
    panelId: "workbench-panel-export",
    tabId: "workbench-tab-export"
  }
];

function getWorkbenchPanelById(panelId: WorkbenchPanelId) {
  return (
    workbenchPanels.find((panel) => panel.id === panelId) ??
    workbenchPanels[0]!
  );
}

function getWorkbenchPanelByHref(href: string) {
  if (href === "#justifications-preuves-current") return getWorkbenchPanelById("evidence");
  if (href === "#manual-mapping-table-title") return getWorkbenchPanelById("mapping");
  return (
    workbenchPanels.find((panel) => panel.href === href) ??
    workbenchPanels[0]!
  );
}

const localDateTimeFormatter = new Intl.DateTimeFormat("fr-CH", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit"
});

function formatDecimalShare(value: string) {
  const ratio = Number(value);

  if (!Number.isFinite(ratio)) {
    return value;
  }

  return `${(ratio * 100).toFixed(1)} %`;
}

const controlLabelByCode = {
  LATEST_VALID_BALANCE_IMPORT_PRESENT: "dernier import valide",
  MANUAL_MAPPING_COMPLETE_ON_LATEST_IMPORT: "mapping manuel complet"
} as const;

const controlStatusLabelByCode: Record<ControlStatus, string> = {
  PASS: "ok",
  FAIL: "bloquant",
  NOT_APPLICABLE: "non applicable"
};

const nextActionLabelByCode = {
  IMPORT_BALANCE: "importer la balance",
  COMPLETE_MANUAL_MAPPING: "completer le mapping manuel"
} as const;

const manualMappingWritableRoles = new Set(["ACCOUNTANT", "MANAGER", "ADMIN"]);

type ReadyMeState = Extract<MeShellState, { kind: "ready" }>;

function ClosingFoldersEntrypointRoute({ meState, sessionActions }: {
  meState: ReadyMeState;
  sessionActions: ReactNode;
}) {
  const preferences=useWorkspacePreferences(meState.activeTenant,meState.workspaceCapabilities?.includes("WORKSPACE_PREFERENCES")===true);
  const [state, setState] = useState<EntrypointRouteState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;

    async function loadEntrypointState() {
      setState({ kind: "loading" });

      setState({
        kind: "list_loading",
        activeTenant: meState.activeTenant
      });

      const listState = await loadClosingFoldersListState(meState.activeTenant);

      if (cancelled) {
        return;
      }

      switch (listState.kind) {
        case "auth_required":
          setState({ kind: "list_auth_required", activeTenant: meState.activeTenant });
          return;
        case "forbidden":
          setState({ kind: "list_forbidden", activeTenant: meState.activeTenant });
          return;
        case "unavailable":
          setState({ kind: "list_unavailable", activeTenant: meState.activeTenant });
          return;
        case "ready": {
          const visibleClosingFolders = listState.closingFolders.filter(
            (closingFolder) => closingFolder.tenantId === meState.activeTenant.tenantId
          );

          if (visibleClosingFolders.length === 0) {
            setState({ kind: "list_empty", activeTenant: meState.activeTenant });
            return;
          }

          setState({
            kind: "list_ready",
            activeTenant: meState.activeTenant,
            closingFolders: visibleClosingFolders
          });
          return;
        }
      }
    }

    void loadEntrypointState();

    return () => {
      cancelled = true;
    };
  }, [meState]);

  const tenant = hasActiveTenant(state)
    ? {
        tenantName: state.activeTenant.tenantName,
        tenantSlug: state.activeTenant.tenantSlug
      }
    : undefined;

  return (
    <AppShell
      densityPreference={preferences.stored ? {comfortable:preferences.stored.density==="comfort",message:preferences.message,
        onChange:on=>preferences.update({density:on?"comfort":"compact"})}:undefined}
      actionZone={sessionActions}
      breadcrumb={[{ label: "Dossiers de closing" }]}
      description="Selectionnez un dossier de closing pour consulter son etat de preparation."
      eyebrow="Portefeuille dossiers"
      sidebarItems={[{ href: "/", label: "Dossiers" }]}
      tenant={tenant}
      title="Dossiers de closing"
    >
      {hasActiveTenant(state) ? (
        <section className="panel p-6">
          <div className="grid gap-6">
            <div className="grid gap-2">
              <p className="label-eyebrow">Dossiers de closing</p>
              <h2 className="text-xl font-semibold text-foreground">Portefeuille de closing</h2>
            </div>
            {state.kind==="list_ready" && preferences.stored && state.closingFolders.some(f=>f.id===preferences.stored?.lastFolder) &&
              <Link to={"/closing-folders/"+preferences.stored.lastFolder}>Dernier dossier consulté · {state.closingFolders.find(f=>f.id===preferences.stored?.lastFolder)?.name}</Link>}
            <ClosingFoldersSlot profile={meState} state={state} enhanced={meState.workspaceCapabilities?.includes("CLOSING_PORTFOLIO")===true} />
          </div>
        </section>
      ) : (
        <section className="panel p-6">
          {state.kind === "loading" ? <StateMessage text="chargement dossiers" /> : null}
          {state.kind === "auth_required" ? <StateMessage text="authentification requise" /> : null}
          {state.kind === "tenant_context_required" ? (
            <StateMessage text="contexte tenant requis" />
          ) : null}
          {state.kind === "profile_unavailable" ? (
            <StateMessage text="profil indisponible" />
          ) : null}
        </section>
      )}
    </AppShell>
  );
}

function ClosingFolderRoute({ meState, sessionActions }: {
  meState: ReadyMeState;
  sessionActions: ReactNode;
}) {
  const { closingFolderId = "" } = useParams();
  const preferences=useWorkspacePreferences(meState.activeTenant,meState.workspaceCapabilities?.includes("WORKSPACE_PREFERENCES")===true);
  const [state, setState] = useState<ClosingRouteState>({ kind: "loading" });
  const location = useLocation();
  const navigate = useNavigate();
  const activePanel = getWorkbenchPanelByHref(location.hash).id;
  function setActivePanel(panelId: WorkbenchPanelId) {
    if (state.kind==="closing_ready" && (panelId!=="overview" || preferences.stored?.lastFolder!==closingFolderId))
      preferences.update({lastFolder:closingFolderId,lastStep:panelId});
    void navigate({ pathname: location.pathname, hash: getWorkbenchPanelById(panelId).href });
  }

  const folderReady=state.kind==="closing_ready";
  useEffect(()=>{if(folderReady && preferences.stored && preferences.stored.lastFolder!==closingFolderId)
    preferences.update({lastFolder:closingFolderId,lastStep:activePanel});},[folderReady,preferences.stored,preferences.update,closingFolderId,activePanel]);
  const [statement,setStatement] = useState<"balance"|"income"|"annex">("balance");
  useEffect(()=>{setStatement("balance");},[closingFolderId]);
  const [assistanceAccount,setAssistanceAccount] = useState<string|null>(null);
  // Reparent the portal container without remounting a running mission or its decision.
  const [assistanceContainer] = useState(() => document.createElement("div"));
  const [globalAssistance, setGlobalAssistance] = useState<HTMLDivElement|null>(null);
  const [accountAssistance, setAccountAssistance] = useState<HTMLDivElement|null>(null);
  useLayoutEffect(() => {
    (accountAssistance ?? globalAssistance)?.appendChild(assistanceContainer);
    return () => assistanceContainer.remove();
  }, [accountAssistance, globalAssistance, assistanceContainer]);
  const assistance = useRef<HTMLDetailsElement>(null);
  const assistanceTrigger = useRef<HTMLElement|null>(null);
  function showAssistance(code:string) {
    setAssistanceAccount(code);
    assistanceTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (assistance.current) { assistance.current.open=true; assistance.current.querySelector("summary")?.focus(); }
  }
  // Every reader of the shared workpapers view participates in the same request order.
  const workspaceReads = useRef(0);
  const mappingReads = useRef(0);
  const currentMissionRoute = useRef<ClosingRouteState | null>(null);
  useLayoutEffect(() => {
    currentMissionRoute.current = state.kind === "closing_ready" && state.closingFolder.id === closingFolderId ? state : null;
    return () => { currentMissionRoute.current = null; };
  }, [state, closingFolderId]);
  const controlsReads = useRef(0);
  const financialReads = useRef(0);
  const importRequestIdRef = useRef(0);
  const historyRequestId = useRef(0);

  useEffect(() => {
    let cancelled = false;

    async function loadShellState() {
      setState({ kind: "loading" });

      const closingFolderState = await loadClosingFolderShellState(closingFolderId, meState.activeTenant);

      if (cancelled) {
        return;
      }

      switch (closingFolderState.kind) {
        case "auth_required":
          setState({ kind: "closing_auth_required", activeTenant: meState.activeTenant });
          return;
        case "forbidden":
          setState({ kind: "closing_forbidden", activeTenant: meState.activeTenant });
          return;
        case "not_found":
          setState({ kind: "closing_not_found", activeTenant: meState.activeTenant });
          return;
        case "unavailable":
          setState({ kind: "closing_unavailable", activeTenant: meState.activeTenant });
          return;
        case "tenant_mismatch":
          setState({ kind: "closing_tenant_mismatch", activeTenant: meState.activeTenant });
          return;
        case "ready": {
          setState({
            kind: "closing_ready",
            activeTenant: meState.activeTenant,
            effectiveRoles: meState.effectiveRoles,
            closingFolder: closingFolderState.closingFolder,
            controlsState: { kind: "loading" },
            financialSummaryState: { kind: "loading" },
            financialStatementsStructuredState: { kind: "loading" },
            workpapersState: { kind: "loading" },
            manualMappingState: { kind: "loading" },
            manualMappingSelectedTargets: {},
            manualMappingMutationState: { kind: "idle" },
            manualMappingRefreshPending: false,
            workpapersPanelRefreshKey: 0,
            mappingSuggestionsRefreshRequestId: 0,
            mappingSuggestionsRefreshOwner: null,
            minimalAnnexRefreshRequestId: 0,
            importState: { kind: "idle" },
            balanceImportHistoryState: { kind: "loading" },
          });

          const mappingRequest = ++mappingReads.current;
          const controlsRequest = ++controlsReads.current;
          const financialRequest = ++financialReads.current;
          const papersRequest = ++workspaceReads.current;
          const [
            controlsState,
            manualMappingState,
            financialSummaryState,
            financialStatementsStructuredState,
            workpapersState,
            balanceImportHistoryState
          ] = await Promise.all([
            loadControlsShellState(
              closingFolderId,
              closingFolderState.closingFolder,
              meState.activeTenant
            ),
            loadManualMappingShellState(
              closingFolderId,
              closingFolderState.closingFolder,
              meState.activeTenant
            ),
            loadFinancialSummaryShellState(
              closingFolderId,
              closingFolderState.closingFolder,
              meState.activeTenant
            ),
            loadFinancialStatementsStructuredShellState(
              closingFolderId,
              closingFolderState.closingFolder,
              meState.activeTenant
            ),
            loadWorkpapersShellState(
              closingFolderId,
              closingFolderState.closingFolder,
              meState.activeTenant
            ),
            loadInitialBalanceImportHistoryState(closingFolderId, meState.activeTenant)
          ]);

          if (cancelled) {
            return;
          }

          setState((currentState) => {
            if (currentState.kind !== "closing_ready") {
              return currentState;
            }

            return {
              ...currentState,
              controlsState: controlsRequest === controlsReads.current ? controlsState : currentState.controlsState,
              financialSummaryState: financialRequest === financialReads.current ? financialSummaryState : currentState.financialSummaryState,
              financialStatementsStructuredState: financialRequest === financialReads.current ? financialStatementsStructuredState : currentState.financialStatementsStructuredState,
              workpapersState: papersRequest === workspaceReads.current ? workpapersState : currentState.workpapersState,
              balanceImportHistoryState,
              manualMappingState: mappingRequest === mappingReads.current ? manualMappingState : currentState.manualMappingState,
              manualMappingSelectedTargets:
                mappingRequest === mappingReads.current && manualMappingState.kind === "ready"
                  ? createManualMappingSelectedTargets(manualMappingState.projection)
                  : currentState.manualMappingSelectedTargets
            };
          });
          return;
        }
      }
    }

    void loadShellState();

    return () => {
      cancelled = true;
    };
  }, [closingFolderId, meState]);

  useEffect(() => () => { importRequestIdRef.current++; historyRequestId.current++; }, [closingFolderId, meState]);

  async function inspectImportVersion(version: number) {
    if (state.kind !== "closing_ready" || !("versions" in state.balanceImportHistoryState)) return;
    const versions = state.balanceImportHistoryState.versions;
    if (!versions.some(v => v.version === version)) return;
    const id = ++historyRequestId.current;
    const diff = await loadBalanceImportDiffPreviousShellState(closingFolderId, version, state.activeTenant);
    if (id !== historyRequestId.current) return;
    setState(current => current.kind === "closing_ready" && current.closingFolder.id === closingFolderId &&
      "versions" in current.balanceImportHistoryState && current.balanceImportHistoryState.versions === versions ?
      { ...current, balanceImportHistoryState: combineBalanceImportHistoryState(versions, version, diff) } : current);
  }

  async function handleImportBalance(file: File, preview: BalancePreview) {
    if (state.kind !== "closing_ready") {
      return;
    }

    const { activeTenant, closingFolder } = state;
    if (closingFolder.status === "ARCHIVED" || state.importState.kind === "uploading" || preview.closingFolderId !== closingFolder.id) return;

    const requestId = importRequestIdRef.current + 1;
    importRequestIdRef.current = requestId;

    setState((currentState) => {
      if (currentState.kind !== "closing_ready") {
        return currentState;
      }

      return {
        ...currentState,
        importState: { kind: "uploading", requestId }
      };
    });

    const importState = await uploadBalanceImport(closingFolderId, activeTenant, file, fetch, preview);

    if (requestId !== importRequestIdRef.current) return;
    const incoherentReceipt = importState.kind === "created" && !isBalanceImportCoherent(importState.balanceImport, closingFolderId, closingFolder);
    if (incoherentReceipt || ["server_error", "network_error", "timeout", "invalid_payload"].includes(importState.kind)) {
      const history = await loadInitialBalanceImportHistoryState(closingFolderId, activeTenant);
      if (requestId !== importRequestIdRef.current) return;
      setState(current => current.kind === "closing_ready" && current.closingFolder.id === closingFolderId ? {
        ...current, balanceImportHistoryState: history,
        importState: {kind: "unconfirmed", historyAvailable: history.kind === "empty" || "versions" in history}
      } : current);
      return;
    }
    if (importState.kind === "created") {
      const successState = {
        kind: "success" as const,
        requestId,
        version: importState.balanceImport.version,
        rowCount: importState.balanceImport.rowCount,
        refreshWarnings: {}
      };

      setState((currentState) => {
        if (currentState.kind !== "closing_ready") {
          return currentState;
        }

        return {
          ...currentState,
          importState: successState,
        };
      });

      await refreshAfterImportSuccess(
        activeTenant,
        closingFolder,
        requestId,
        importState.balanceImport.version
      );
      return;
    }

    setState((currentState) => {
      if (currentState.kind !== "closing_ready") {
        return currentState;
      }

      return {
        ...currentState,
        importState: mapUploadResultToImportState(importState)
      };
    });
  }

  function handleManualMappingTargetChange(accountCode: string, targetCode: string) {
    setState((currentState) => {
      if (currentState.kind !== "closing_ready") {
        return currentState;
      }

      return {
        ...currentState,
        manualMappingSelectedTargets: {
          ...currentState.manualMappingSelectedTargets,
          [accountCode]: targetCode === "" ? undefined : targetCode
        }
      };
    });
  }

  const [unconfirmedMapping,setUnconfirmedMapping]=useState<string|null>(null);
  async function readMissionMapping(): Promise<ManualMappingRefreshWarnings> {
    const route = currentMissionRoute.current;
    if (route?.kind !== "closing_ready" || route.closingFolder.id !== closingFolderId ||
        route.activeTenant.tenantId !== meState.activeTenant.tenantId || route.manualMappingRefreshPending) {
      return { mappingFailed: true };
    }
    return refreshManualMappingCoreSurfaces(route.activeTenant, route.closingFolder, "mission_read", { refreshSuggestions: false });
  }
  async function reconcileMapping(){
    if(!unconfirmedMapping || state.kind!=="closing_ready")return;
    const {activeTenant,closingFolder}=state;
    const fresh=await loadManualMappingShellState(closingFolderId,closingFolder,activeTenant);
    if (fresh.kind === "ready") {
      await refreshManualMappingCoreSurfaces(activeTenant, closingFolder, "put_success",
        { refreshSuggestions: true, preserveStatus: true, confirmedMapping: fresh });
      setUnconfirmedMapping(null);
    }
    setState(current=>current.kind==="closing_ready" && current.activeTenant.tenantId===activeTenant.tenantId && current.closingFolder.id===closingFolder.id
      ? {...current,manualMappingState:fresh,manualMappingMutationState:fresh.kind==="ready"?{kind:"idle"}:current.manualMappingMutationState,
        manualMappingRefreshPending:fresh.kind!=="ready",manualMappingSelectedTargets:fresh.kind==="ready"?{...createManualMappingSelectedTargets(fresh.projection),[unconfirmedMapping]:current.manualMappingSelectedTargets[unconfirmedMapping]}:current.manualMappingSelectedTargets}:current);
  }
  async function handleSaveManualMapping(accountCode: string) {
    if (state.kind !== "closing_ready" || state.manualMappingState.kind !== "ready") {
      return;
    }

    const selectedTargetCode = state.manualMappingSelectedTargets[accountCode];
    const currentMapping = findManualMappingForAccount(state.manualMappingState.projection, accountCode);

    if (
      selectedTargetCode === undefined ||
      !canWriteManualMapping(state) ||
      !state.manualMappingState.projection.lines.some((line) => line.accountCode === accountCode) ||
      !getSelectableTargetCodes(state.manualMappingState.projection).has(selectedTargetCode) ||
      currentMapping?.targetCode === selectedTargetCode
    ) {
      return;
    }

    ++mappingReads.current;
    setState((currentState) => {
      if (currentState.kind !== "closing_ready") {
        return currentState;
      }

      return {
        ...currentState,
        manualMappingMutationState: { kind: "put_submitting" },
        manualMappingRefreshPending: true
      };
    });

    const result = await upsertManualMapping(
      closingFolderId,
      state.activeTenant,
      {
        accountCode,
        targetCode: selectedTargetCode
      }
    );

    if (result.kind === "success") {
      if (
        result.mapping.accountCode !== accountCode ||
        result.mapping.targetCode !== selectedTargetCode
      ) {
        setUnconfirmedMapping(accountCode);
        setState((currentState) => {
          if (currentState.kind !== "closing_ready") {
            return currentState;
          }

          return {
            ...currentState,
            manualMappingMutationState: { kind: "invalid_payload" },
            manualMappingRefreshPending: true
          };
        });
        return;
      }

      setState((currentState) => {
        if (currentState.kind !== "closing_ready") {
          return currentState;
        }

        return {
          ...currentState,
          manualMappingMutationState: {
            kind: "put_success",
            refreshWarnings: {}
          }
        };
      });

      await refreshManualMappingCoreSurfaces(
        state.activeTenant,
        state.closingFolder,
        "put_success",
        { refreshSuggestions: true }
      );
      return;
    }

    const uncertain=["server_error","network_error","timeout","unexpected","invalid_payload"].includes(result.kind);
    if(uncertain)setUnconfirmedMapping(accountCode);
    setState((currentState) => {
      if (currentState.kind !== "closing_ready") {
        return currentState;
      }

      return {
        ...currentState,
        manualMappingMutationState: mapManualMappingMutationResult(result),
        manualMappingRefreshPending: uncertain
      };
    });
  }

  async function handleDeleteManualMapping(accountCode: string) {
    if (state.kind !== "closing_ready" || state.manualMappingState.kind !== "ready") {
      return;
    }

    if (
      !canWriteManualMapping(state) ||
      findManualMappingForAccount(state.manualMappingState.projection, accountCode) === undefined
    ) {
      return;
    }

    ++mappingReads.current;
    setState((currentState) => {
      if (currentState.kind !== "closing_ready") {
        return currentState;
      }

      return {
        ...currentState,
        manualMappingMutationState: { kind: "delete_submitting" },
        manualMappingRefreshPending: true
      };
    });

    const result = await deleteManualMapping(closingFolderId, state.activeTenant, accountCode);

    if (result.kind === "success") {
      setState((currentState) => {
        if (currentState.kind !== "closing_ready") {
          return currentState;
        }

        return {
          ...currentState,
          manualMappingMutationState: {
            kind: "delete_success",
            refreshWarnings: {}
          }
        };
      });

      await refreshManualMappingCoreSurfaces(
        state.activeTenant,
        state.closingFolder,
        "delete_success",
        { refreshSuggestions: true }
      );
      return;
    }

    const uncertain=["server_error","network_error","timeout","unexpected","invalid_payload"].includes(result.kind);
    if(uncertain)setUnconfirmedMapping(accountCode);
    setState((currentState) => {
      if (currentState.kind !== "closing_ready") {
        return currentState;
      }

      return {
        ...currentState,
        manualMappingMutationState: mapManualMappingMutationResult(result),
        manualMappingRefreshPending: uncertain
      };
    });
  }

  async function refreshAfterPosting() {
    if (state.kind !== "closing_ready") return;
    const tenant=state.activeTenant, folder=state.closingFolder;
    const financialRequest = ++financialReads.current;
    const papersRequest = ++workspaceReads.current;
    const [summary,statements,papers]=await Promise.all([loadFinancialSummaryShellState(folder.id,folder,tenant),
      loadFinancialStatementsStructuredShellState(folder.id,folder,tenant),loadWorkpapersShellState(folder.id,folder,tenant)]);
    setState(current=>current.kind==="closing_ready" && current.closingFolder.id===folder.id && current.activeTenant.tenantId===tenant.tenantId ?
      {...current,financialSummaryState:financialRequest === financialReads.current ? summary : current.financialSummaryState,
        financialStatementsStructuredState:financialRequest === financialReads.current ? statements : current.financialStatementsStructuredState,workpapersState:papersRequest === workspaceReads.current ? papers : current.workpapersState,
        workpapersPanelRefreshKey:current.workpapersPanelRefreshKey+1,minimalAnnexRefreshRequestId:current.minimalAnnexRefreshRequestId+1}:current);
  }

  async function refreshAfterImportSuccess(
    activeTenant: ActiveTenant,
    closingFolder: ClosingFolderSummary,
    requestId: number,
    importedVersion: number
  ) {
    const refreshedClosingFolderState = await loadClosingFolderShellState(closingFolderId, activeTenant);
    if (refreshedClosingFolderState.kind === "auth_required" || refreshedClosingFolderState.kind === "forbidden" || refreshedClosingFolderState.kind === "not_found" || refreshedClosingFolderState.kind === "tenant_mismatch") {
      const kind = refreshedClosingFolderState.kind;
      setState(current => current.kind === "closing_ready" && current.activeTenant.tenantId === activeTenant.tenantId && current.closingFolder.id === closingFolderId
        ? { kind: ("closing_" + kind) as "closing_auth_required" | "closing_forbidden" | "closing_not_found" | "closing_tenant_mismatch", activeTenant } : current);
      return;
    }
    const nextClosingFolder =
      refreshedClosingFolderState.kind === "ready"
        ? refreshedClosingFolderState.closingFolder
        : closingFolder;

    const mappingRequest = ++mappingReads.current;
    const controlsRequest = ++controlsReads.current;
    const financialRequest = ++financialReads.current;
    const papersRequest = ++workspaceReads.current;
    const [
      refreshedControlsState,
      refreshedManualMappingState,
      refreshedFinancialSummaryState,
      refreshedFinancialStatementsStructuredState,
      refreshedWorkpapersState,
      refreshedBalanceImportHistoryResult
    ] = await Promise.all([
      loadControlsShellState(closingFolderId, nextClosingFolder, activeTenant),
      loadManualMappingShellState(closingFolderId, nextClosingFolder, activeTenant),
      loadFinancialSummaryShellState(closingFolderId, nextClosingFolder, activeTenant),
      loadFinancialStatementsStructuredShellState(closingFolderId, nextClosingFolder, activeTenant),
      loadWorkpapersShellState(closingFolderId, nextClosingFolder, activeTenant),
      refreshBalanceImportHistoryAfterImport(closingFolderId, activeTenant, importedVersion)
    ]);

    const refreshWarnings: ImportRefreshWarnings = {
      closingFailed: refreshedClosingFolderState.kind !== "ready",
      controlsFailed: refreshedControlsState.kind !== "ready",
      mappingFailed: refreshedManualMappingState.kind !== "ready",
      financialSummaryFailed: refreshedFinancialSummaryState.kind !== "ready",
      financialStatementsFailed: refreshedFinancialStatementsStructuredState.kind !== "ready",
      workpapersFailed: refreshedWorkpapersState.kind !== "ready",
      importHistoryFailed: !refreshedBalanceImportHistoryResult.versionsSucceeded,
      importDiffFailed: !refreshedBalanceImportHistoryResult.diffSucceeded
    };

    setState((currentState) => {
      if (currentState.kind !== "closing_ready" || currentState.importState.kind !== "success") {
        return currentState;
      }

      const nextImportState = updateImportSuccessRefreshWarnings(
        currentState.importState,
        requestId,
        refreshWarnings
      );

      if (nextImportState === currentState.importState) {
        return currentState;
      }

      return {
        ...currentState,
        closingFolder:
          refreshedClosingFolderState.kind === "ready"
            ? refreshedClosingFolderState.closingFolder
            : currentState.closingFolder,
        controlsState: controlsRequest === controlsReads.current ? refreshedControlsState : currentState.controlsState,
        financialSummaryState: financialRequest === financialReads.current ? refreshedFinancialSummaryState : currentState.financialSummaryState,
        financialStatementsStructuredState: financialRequest === financialReads.current ? refreshedFinancialStatementsStructuredState : currentState.financialStatementsStructuredState,
        workpapersState: papersRequest === workspaceReads.current ? refreshedWorkpapersState : currentState.workpapersState,
        balanceImportHistoryState: refreshedBalanceImportHistoryResult.state,
        manualMappingState: mappingRequest === mappingReads.current ? refreshedManualMappingState : currentState.manualMappingState,
        manualMappingSelectedTargets:
          mappingRequest === mappingReads.current && refreshedManualMappingState.kind === "ready"
            ? createManualMappingSelectedTargets(refreshedManualMappingState.projection)
            : currentState.manualMappingSelectedTargets,
        importState: nextImportState,
        workpapersPanelRefreshKey: currentState.workpapersPanelRefreshKey + 1,
        mappingSuggestionsRefreshRequestId: currentState.mappingSuggestionsRefreshRequestId + 1,
        mappingSuggestionsRefreshOwner: "import"
      };
    });
  }

  async function refreshManualMappingCoreSurfaces(
    activeTenant: ActiveTenant,
    closingFolder: ClosingFolderSummary,
    successKind: "put_success" | "delete_success" | "mission_read",
    options: { refreshSuggestions: boolean; preserveStatus?: boolean; confirmedMapping?: Awaited<ReturnType<typeof loadManualMappingShellState>> }
  ): Promise<ManualMappingRefreshWarnings> {
    const session = captureSessionGuard();
    const missionRead = successKind === "mission_read";
    const mappingRequest = ++mappingReads.current;
    const controlsRequest = ++controlsReads.current;
    const financialRequest = ++financialReads.current;
    const papersRequest = ++workspaceReads.current;
    const [
      refreshedManualMappingState,
      refreshedControlsState,
      refreshedFinancialSummaryState,
      refreshedFinancialStatementsStructuredState,
      refreshedWorkpapersState
    ] = await Promise.all([
      options.confirmedMapping ?? loadManualMappingShellState(closingFolderId, closingFolder, activeTenant),
      loadControlsShellState(closingFolderId, closingFolder, activeTenant),
      loadFinancialSummaryShellState(closingFolderId, closingFolder, activeTenant),
      loadFinancialStatementsStructuredShellState(closingFolderId, closingFolder, activeTenant),
      loadWorkpapersShellState(closingFolderId, closingFolder, activeTenant)
    ]);
    const refreshWarnings: ManualMappingRefreshWarnings = {
      mappingFailed: refreshedManualMappingState.kind !== "ready",
      controlsFailed: refreshedControlsState.kind !== "ready",
      financialSummaryFailed: refreshedFinancialSummaryState.kind !== "ready",
      financialStatementsFailed: refreshedFinancialStatementsStructuredState.kind !== "ready",
      workpapersFailed: refreshedWorkpapersState.kind !== "ready"
    };

    if (missionRead && (!session() || mappingRequest !== mappingReads.current || refreshWarnings.mappingFailed)) {
      return { ...refreshWarnings, mappingFailed: true };
    }

    setState((currentState) => {
      if (currentState.kind !== "closing_ready" || currentState.closingFolder.id !== closingFolder.id || currentState.activeTenant.tenantId !== activeTenant.tenantId) {
        return currentState;
      }

      if (!session() || (missionRead && (mappingRequest !== mappingReads.current || currentState.manualMappingRefreshPending))) {
        return currentState;
      }

      let selected = currentState.manualMappingSelectedTargets;
      if (mappingRequest === mappingReads.current && refreshedManualMappingState.kind === "ready") {
        selected = createManualMappingSelectedTargets(refreshedManualMappingState.projection);
        if (missionRead && currentState.manualMappingState.kind === "ready") {
          const previous = createManualMappingSelectedTargets(currentState.manualMappingState.projection);
          for (const [code, draft] of Object.entries(currentState.manualMappingSelectedTargets)) {
            if (code in selected && draft !== previous[code]) selected[code] = draft;
          }
        }
      }

      return {
        ...currentState,
        controlsState: controlsRequest === controlsReads.current ? refreshedControlsState : currentState.controlsState,
        financialSummaryState: financialRequest === financialReads.current ? refreshedFinancialSummaryState : currentState.financialSummaryState,
        financialStatementsStructuredState: financialRequest === financialReads.current ? refreshedFinancialStatementsStructuredState : currentState.financialStatementsStructuredState,
        workpapersState: papersRequest === workspaceReads.current ? refreshedWorkpapersState : currentState.workpapersState,
        manualMappingState: mappingRequest === mappingReads.current ? refreshedManualMappingState : currentState.manualMappingState,
        manualMappingSelectedTargets: selected,
        manualMappingMutationState: missionRead || options.preserveStatus ? currentState.manualMappingMutationState : {
          kind: successKind,
          refreshWarnings
        },
        manualMappingRefreshPending: false,
        workpapersPanelRefreshKey: currentState.workpapersPanelRefreshKey + 1,
        mappingSuggestionsRefreshRequestId: options.refreshSuggestions
          ? currentState.mappingSuggestionsRefreshRequestId + 1
          : currentState.mappingSuggestionsRefreshRequestId,
        mappingSuggestionsRefreshOwner: options.refreshSuggestions
          ? "manual_mapping"
          : currentState.mappingSuggestionsRefreshOwner
      };
    });

    return refreshWarnings;
  }

  const handleMappingSuggestionsRefreshSettled = useCallback(
    (requestId: number, succeeded: boolean) => {
      if (succeeded) {
        return;
      }

      setState((currentState) => {
        if (
          currentState.kind !== "closing_ready" ||
          currentState.mappingSuggestionsRefreshRequestId !== requestId
        ) {
          return currentState;
        }

        if (
          currentState.mappingSuggestionsRefreshOwner === "import" &&
          currentState.importState.kind === "success"
        ) {
          return {
            ...currentState,
            importState: {
              ...currentState.importState,
              refreshWarnings: {
                ...currentState.importState.refreshWarnings,
                suggestionsFailed: true
              }
            }
          };
        }

        if (
          currentState.mappingSuggestionsRefreshOwner === "manual_mapping" &&
          (currentState.manualMappingMutationState.kind === "put_success" ||
            currentState.manualMappingMutationState.kind === "delete_success")
        ) {
          return {
            ...currentState,
            manualMappingMutationState: {
              ...currentState.manualMappingMutationState,
              refreshWarnings: {
                ...currentState.manualMappingMutationState.refreshWarnings,
                suggestionsFailed: true
              }
            }
          };
        }

        return currentState;
      });
    },
    []
  );

  const handleExportPackCreateSucceeded = useCallback(() => {
    setState((currentState) => {
      if (currentState.kind !== "closing_ready") {
        return currentState;
      }

      return {
        ...currentState,
        minimalAnnexRefreshRequestId: currentState.minimalAnnexRefreshRequestId + 1
      };
    });
  }, []);

  const tenant =
    "activeTenant" in state
      ? {
          tenantName: state.activeTenant.tenantName,
          tenantSlug: state.activeTenant.tenantSlug
        }
      : undefined;
  const applyCurrentBatch = async (command:BatchMappingCommand):Promise<BatchMappingOutcome> => {
                  if (state.kind!=="closing_ready" || !canWriteManualMapping(state)) return {kind:"refused"};
                  ++mappingReads.current;
                  setState(current => current.kind === "closing_ready" ? {...current,manualMappingRefreshPending:true} : current);
                  const outcome = await applyMappingBatch(closingFolderId,state.activeTenant,command);
                  await refreshManualMappingCoreSurfaces(state.activeTenant,state.closingFolder,"put_success",{refreshSuggestions:true,preserveStatus:true});
                  return outcome;
                };
  const foldersHistory = state.kind==="closing_ready" ? state.balanceImportHistoryState : null;
  const units = new Map(foldersHistory && "versions" in foldersHistory ? foldersHistory.versions.map(v=>[v.version,v.currency]) : []);
  const currentUnit = state.kind==="closing_ready" && state.manualMappingState.kind==="ready" ? units.get(state.manualMappingState.projection.latestImportVersion??0)??null : null;
  const [accountPostings,setAccountPostings]=useState<PostedAdjustment[]|null>(null);
  const postingsTenant=state.kind==="closing_ready" && meState.workspaceCapabilities?.includes("JOURNAL_POSTINGS") && (activePanel==="previews" || activePanel==="mapping")?state.activeTenant:undefined;
  const currentMapping=state.kind==="closing_ready" && state.manualMappingState.kind==="ready"?state.manualMappingState.projection:null;
  useEffect(()=>{
    let current=true;setAccountPostings(null);
    if(postingsTenant && currentMapping?.latestImportVersion)void postingHistory(postingsTenant,closingFolderId).then(result=>{if(current && result.ok)setAccountPostings(result.value);});
    return ()=>{current=false;};
  },[postingsTenant,closingFolderId,currentMapping,activePanel]);
  const summaryVersion = state.kind === "closing_ready" && state.financialSummaryState.kind === "ready"
    ? state.financialSummaryState.summary.latestImportVersion : null;
  const summaryCurrency = summaryVersion == null ? null : units.get(summaryVersion) ?? null;
  const sameMappingVersion = summaryVersion != null && currentMapping?.latestImportVersion === summaryVersion;
  const lastStep=preferences.stored?.lastFolder===closingFolderId?preferences.stored.lastStep:undefined;
  const resumable = state.kind==="closing_ready" && lastStep && lastStep!=="overview" && (
    lastStep==="journal" ? !!meState.workspaceCapabilities?.includes("JOURNAL_DRAFTS") && !!currentMapping?.latestImportVersion :
    lastStep==="mapping" ? !!currentMapping?.latestImportVersion :
    lastStep==="evidence" ? state.workpapersState.kind==="ready" && state.workpapersState.workpapers.items.length>0 :
    lastStep==="previews" ? state.financialSummaryState.kind==="ready" && state.financialSummaryState.summary.statementState!=="NO_DATA" :
    lastStep==="import" ? state.closingFolder.status!=="ARCHIVED" || units.size>0 :
    lastStep==="export" ? state.controlsState.kind==="ready" && (state.controlsState.controls.readiness==="READY" || state.closingFolder.status==="ARCHIVED") :
    lastStep==="controls" ? state.controlsState.kind==="ready" : true);
  const [packCount, setPackCount] = useState<number|null>(null);
  const [confirmedSteps,setConfirmedSteps]=useState<Record<string,{stateLabel:string;detail:string}>>({});
  const stepTenant=state.kind==="closing_ready"?state.activeTenant:undefined;
  const reviewFolder = state.kind==="closing_ready" ? state.closingFolder : null;
  const reviewSource = useRef<{tenant:ActiveTenant; folder:string}|null>(null);
  const returnedFromReviewSource = activePanel==="controls" && reviewSource.current?.tenant===stepTenant && reviewSource.current?.folder===closingFolderId;
  const visitingReviewSource = location.state?.folder===closingFolderId && location.state?.fromReview===true;
  useEffect(()=>{
    if (!stepTenant || !reviewFolder) { reviewSource.current=null; return; }
    if (activePanel!=="controls") {
      if (visitingReviewSource) reviewSource.current = {tenant:stepTenant,folder:closingFolderId};
      return;
    }
    if (reviewSource.current?.tenant!==stepTenant || reviewSource.current?.folder!==closingFolderId) return;
    let current = true;
    const controlsRequest = ++controlsReads.current;
    const papersRequest = ++workspaceReads.current;
    setState(old=>old.kind==="closing_ready" && old.closingFolder.id===closingFolderId && old.activeTenant===stepTenant
      ? {...old,workpapersState:{kind:"loading"},controlsState:{kind:"loading"}} : old);
    void Promise.all([loadWorkpapersShellState(closingFolderId,reviewFolder,stepTenant),loadControlsShellState(closingFolderId,reviewFolder,stepTenant)]).then(([papers,controls])=>{
      if (!current) return;
      reviewSource.current=null;
      setState(old=>old.kind==="closing_ready" && old.closingFolder.id===closingFolderId && old.activeTenant===stepTenant
        ? {...old,workpapersState:papersRequest === workspaceReads.current ? papers : old.workpapersState,controlsState:controlsRequest === controlsReads.current ? controls : old.controlsState,workpapersPanelRefreshKey:old.workpapersPanelRefreshKey+1} : old);
    });
    return ()=>{current=false;};
  },[activePanel,visitingReviewSource,stepTenant,reviewFolder,closingFolderId]);
  const canReadPreparation = !!meState.workspaceCapabilities?.includes("JOURNAL_POSTINGS");
  const canReadReview = !!meState.workspaceCapabilities?.includes("CLOSING_REVIEW");
  const stepRevision = state.kind === "closing_ready" ? state.minimalAnnexRefreshRequestId + state.workpapersPanelRefreshKey : 0;
  const [reviewRevision, setReviewRevision] = useState(0);
  const refreshStepReview = useCallback(() => setReviewRevision(n => n + 1), []);
  const [reviewBlockers, setReviewBlockers] = useState<string[]>([]);
  useEffect(()=>{
    setConfirmedSteps({}); setReviewBlockers([]);
    if (!stepTenant || (!canReadPreparation && !canReadReview)) return;
    let current=true;
    void Promise.all([canReadPreparation ? preparationBasis(stepTenant,closingFolderId) : null,canReadReview ? readReview(stepTenant,closingFolderId) : null,loadExportPacksShellState(closingFolderId,stepTenant)]).then(([prep,review,packs])=>{
      if(!current)return;
      const steps:Record<string,{stateLabel:string;detail:string}>={};
      if(prep?.ok){
        const p=prep.value;
        steps.Bouclement={stateLabel:p.last?.basisHash===p.basis.hash?"préparé":p.last?"à revoir":"à préparer",detail:p.basis.openDrafts.length+" brouillon(s) à traiter sur la balance v"+p.basis.importVersion};
      }
      if (review?.ok) {
        steps.Revue = {stateLabel: review.value.current ? "revue terminée" : review.value.history.length ? "à revoir" : review.value.blockers.length ? "à traiter" : "à conclure",
          detail: review.value.blockers.length + " point(s) bloquant la conclusion"};
        setReviewBlockers(review.value.blockers);
      }
      if(packs.kind==="ready")steps.Export={stateLabel:packs.exportPacks.length?"pack disponible":"aucun pack",detail:packs.exportPacks.length+" pack(s) généré(s)"};
      setConfirmedSteps(steps);
    });
    return ()=>{current=false;};
  },[canReadPreparation,canReadReview,stepTenant,closingFolderId,activePanel,stepRevision,reviewRevision]);
  const cockpitModel = state.kind === "closing_ready" ? createCockpitModel(state) : null;
  if(cockpitModel)cockpitModel.steps=cockpitModel.steps.map(step=>({...step,...confirmedSteps[step.label],
    ...(step.label==="Export" && packCount!==null ? {stateLabel:packCount?"pack disponible":"aucun pack",detail:packCount+" pack(s) généré(s)"} : {})}));

  return (
    <AppShell
      densityPreference={preferences.stored ? {comfortable:preferences.stored.density==="comfort",message:preferences.message,
        onChange:on=>preferences.update({density:on?"comfort":"compact"})}:undefined}
      actionZone={sessionActions}
      breadcrumb={[
        { label: "Dossiers de closing", href: "/" },
        { label: "Dossier" }
      ]}
      description={
        cockpitModel === null
          ? "Cockpit de closing en cours de chargement."
          : `${formatClosingPeriod(
              cockpitModel.closingFolder.periodStartOn,
              cockpitModel.closingFolder.periodEndOn
            )} · ${cockpitModel.closingFolder.status === "ARCHIVED" ? "Archivé" : "En préparation"}`
      }
      eyebrow="Dossier courant"
      sidebarItems={[
        { href: "/", label: "Dossiers" },
        { href: `/closing-folders/${closingFolderId}`, label: "Synthèse" }
      ]}
      tenant={tenant}
      title={cockpitModel?.closingFolder.name ?? "Dossier de closing"}
    >
      {state.kind === "closing_ready" ? (
        <section aria-label={state.closingFolder.name} className="grid grid-cols-[minmax(0,1fr)] min-w-0 gap-4 overflow-x-hidden">
            {meState.workspaceCapabilities?.includes("CLOSING_SUCCESSOR") && <ClosingFolderSuccessorPanel key={state.activeTenant.tenantId+closingFolderId} tenant={state.activeTenant} folder={closingFolderId} allowed={hasManualMappingWritableRole(state.effectiveRoles)}/>}
          {activePanel==="evidence" && location.state?.folder===closingFolderId && location.state?.fromMapping && <button type="button" onClick={()=>void navigate({pathname:location.pathname,hash:"#mapping"},{state:{folder:closingFolderId,mappingAccount:location.state.accountCode}})}>Retour au compte</button>}
          {location.state?.folder===closingFolderId && location.state.fromReview && activePanel!=="controls" &&
            <button type="button" className="justify-self-start" onClick={()=>setActivePanel("controls")}>Retour à la revue</button>}
          {location.state?.folder===closingFolderId && location.state.fromStatements && activePanel!=="previews" &&
            <button type="button" className="justify-self-start" onClick={()=>setActivePanel("previews")}>Retour aux états</button>}
          <ClosingCockpit
            activePanel={activePanel}
            model={cockpitModel ?? createCockpitModel(state)}
            onPanelChange={setActivePanel}
          />

          <WorkbenchPanel activePanel={activePanel} panelId="overview">
            {resumable && lastStep &&
              <button type="button" onClick={()=>setActivePanel(lastStep)}>Reprendre · {getWorkbenchPanelById(lastStep).label}</button>}

            {activePanel==="overview" && meState.workspaceCapabilities?.includes("CLOSING_ACTIVITY") && <ClosingActivityPanel key={state.activeTenant.tenantId+closingFolderId} tenant={state.activeTenant} folder={closingFolderId}/>}
            <OverviewWorkbenchPanel
              activeTenant={state.activeTenant}
              model={cockpitModel ?? createCockpitModel(state)}
              onPanelChange={setActivePanel}
            />
          </WorkbenchPanel>

          <WorkbenchPanel activePanel={activePanel} panelId="import">
            {activePanel==="import" && <ContextControl panel="import" state={state.controlsState} toMapping={()=>setActivePanel("mapping")}/>}
            <div className="grid gap-6">
              <div className="grid gap-2">
                <p className="label-eyebrow">Import balance</p>
                <h3 className="text-xl font-semibold text-foreground">Revue des imports balance</h3>
                <p className="text-sm text-muted-foreground">
                  {formatImportBalanceIntro(state.balanceImportHistoryState)}
                </p>
              </div>
              <BalanceImportHistoryPanel activity={meState.workspaceCapabilities?.includes("CLOSING_ACTIVITY")?id=><ClosingActivityPanel tenant={state.activeTenant} folder={closingFolderId} object={{kind:"BALANCE_IMPORT",id}}/>:undefined}
                state={state.balanceImportHistoryState}
                onSelectVersion={inspectImportVersion}
                uploadSlot={
                  <div className="grid gap-2">
                    {state.closingFolder.status !== "ARCHIVED" && hasManualMappingWritableRole(state.effectiveRoles) &&
                      <ImportPreviewPanel baseCurrency={currentMapping?.latestImportVersion?{version:currentMapping.latestImportVersion,unit:currentUnit}:undefined} reviewLabel={canReadReview ? confirmedSteps.Revue?.stateLabel ?? "indisponible" : undefined} papers={state.workpapersState.kind==="ready"?state.workpapersState.workpapers:undefined} mapping={state.manualMappingState.kind==="ready"?state.manualMappingState.projection:undefined} journal={meState.workspaceCapabilities?.includes("JOURNAL_POSTINGS")} declareCurrency={meState.workspaceCapabilities?.includes("IMPORT_MONETARY_UNIT")} folderId={closingFolderId} tenant={state.activeTenant}
                        context={state.closingFolder.name + " · " + formatClosingPeriod(state.closingFolder.periodStartOn, state.closingFolder.periodEndOn)}
                        disabled={state.importState.kind === "uploading" || (state.importState.kind === "unconfirmed" && !state.importState.historyAvailable)} onConfirm={handleImportBalance}/>}
                    <ImportBalanceStatus closingFolder={state.closingFolder} importState={state.importState}/>
                  </div>
                }
              />
            </div>
          </WorkbenchPanel>

          <WorkbenchPanel activePanel={activePanel} panelId="mapping">
            {activePanel==="mapping" && <ContextControl panel="mapping" state={state.controlsState} toMapping={()=>setActivePanel("mapping")}/>}
            <div className="grid gap-6">
              <div className="grid gap-2">
                <p className="label-eyebrow">Mapping manuel</p>
                <h3 className="text-xl font-semibold text-foreground">Revue du mapping</h3>
              </div>
              {activePanel==="mapping" && meState.workspaceCapabilities?.includes("CLOSING_SUCCESSOR") && <PriorMappingPanel key={state.activeTenant.tenantId+closingFolderId} folder={closingFolderId} tenant={state.activeTenant} writable={canWriteManualMapping(state)} onBatch={applyCurrentBatch}/>}
              {unconfirmedMapping && <p role="status">Résultat à vérifier pour le compte {unconfirmedMapping}. <button type="button" onClick={()=>void reconcileMapping()}>Relire l’affectation</button></p>}
              <ManualMappingSlot activityTenant={meState.workspaceCapabilities?.includes("CLOSING_ACTIVITY")?state.activeTenant:undefined} focusRequest={activePanel==="mapping" && location.state?.mappingAccount?location.key:undefined} onWorkpaperQueue={accountCode=>void navigate({pathname:location.pathname,hash:"#evidence"},{state:{folder:closingFolderId,queue:"waiting",accountCode,importVersion:currentMapping?.latestImportVersion}})} postings={accountPostings} currency={currentUnit} requested={location.state?.folder===closingFolderId?location.state.mappingAccount:undefined} papers={state.workpapersState.kind==="ready"?state.workpapersState.workpapers:undefined} onJournal={meState.workspaceCapabilities?.includes("JOURNAL_POSTINGS")?code=>void navigate({pathname:location.pathname,hash:"#bouclement"},{state:{folder:closingFolderId,journalAccount:code}}):undefined} flagTenant={meState.workspaceCapabilities?.includes("MAPPING_REVIEW_FLAGS")?state.activeTenant:undefined}
                closingFolder={state.closingFolder}
                effectiveRoles={state.effectiveRoles}
                manualMappingMutationState={state.manualMappingMutationState}
                manualMappingRefreshPending={state.manualMappingRefreshPending}
                selectedTargets={state.manualMappingSelectedTargets}
                state={state.manualMappingState}
                assistanceSlot={setAccountAssistance} onSelectAccount={setAssistanceAccount}
                onAssistance={showAssistance}
                onWorkpaper={accountCode => void navigate({pathname:location.pathname,hash:"#evidence"}, {
                  state:{folder:closingFolderId,fromMapping:true, accountCode, importVersion:state.manualMappingState.kind==="ready" ? state.manualMappingState.projection.latestImportVersion : null}
                })}
                onBatch={applyCurrentBatch}
                onDelete={handleDeleteManualMapping}
                onSave={handleSaveManualMapping}
                onTargetChange={handleManualMappingTargetChange}
              />
              <div ref={setGlobalAssistance}/>
              {createPortal(<details ref={assistance} className="rounded-lg border p-3" onToggle={e=>{
                if (!e.currentTarget.open && assistanceTrigger.current?.isConnected) {
                  assistanceTrigger.current.focus(); assistanceTrigger.current=null;
                }
              }}><summary>Assistance{assistanceAccount ? " · compte " + assistanceAccount : ""}</summary>
              <AiMappingSuggestionsPanel
                accountCode={assistanceAccount}
                sharedMissions={meState.workspaceCapabilities?.includes("M4_SHARED_MISSIONS") && state.effectiveRoles?.includes("ACCOUNTANT")}
                missionWritable={state.effectiveRoles?.includes("ACCOUNTANT") === true && state.closingFolder.status === "DRAFT"}
                onReadMissionMapping={readMissionMapping}
                activeTenant={state.activeTenant}
                closingFolderId={state.closingFolder.id}
                key={`ai-mapping-suggestion-${state.activeTenant.tenantId}-${state.closingFolder.id}`}
                selectableTargets={
                  state.manualMappingState.kind === "ready"
                    ? state.manualMappingState.projection.targets
                    : []
                }
                onManualMappingMutationConfirmed={() =>
                  refreshManualMappingCoreSurfaces(
                    state.activeTenant,
                    state.closingFolder,
                    "put_success",
                    { refreshSuggestions: false }
                  )
                }
                onSuggestionsRefreshSettled={handleMappingSuggestionsRefreshSettled}
                suggestionsRefreshRequestId={state.mappingSuggestionsRefreshRequestId}
              />
              </details>, assistanceContainer)}
            </div>
          </WorkbenchPanel>

          <WorkbenchPanel activePanel={activePanel} panelId="journal">
            {meState.workspaceCapabilities?.includes("JOURNAL_DRAFTS") ? <AdjustmentJournalPanel units={units} activityEnabled={meState.workspaceCapabilities?.includes("CLOSING_ACTIVITY")} currency={currentUnit} requestedPosting={activePanel==="journal" && location.state?.folder===closingFolderId?location.state.journalPosting:undefined} requestedAccount={location.state?.folder===closingFolderId?location.state.journalAccount:undefined} postingEnabled={meState.workspaceCapabilities.includes("JOURNAL_POSTINGS")} onChanged={refreshAfterPosting} key={state.activeTenant.tenantId + "/" + state.closingFolder.id} active={activePanel === "journal"} tenant={state.activeTenant} folder={state.closingFolder}
              mapping={state.manualMappingState.kind === "ready" ? state.manualMappingState.projection : null}
              writable={state.closingFolder.status !== "ARCHIVED" && hasManualMappingWritableRole(state.effectiveRoles)}/> : <p>Le journal de bouclement est indisponible dans cet environnement.</p>}
          </WorkbenchPanel>

          <WorkbenchPanel activePanel={activePanel} panelId="controls">
            <div className="grid gap-6">
              <div className="grid gap-2">
                <p className="label-eyebrow">Controles</p>
                <h3 className="text-xl font-semibold text-foreground">Etat de preparation</h3>
              </div>
              <ControlsSlot state={state.controlsState} onCorrect={panel=>void navigate({pathname:location.pathname,hash:getWorkbenchPanelById(panel).href},{state:{folder:closingFolderId,fromReview:true}})}/>
              {meState.workspaceCapabilities?.includes("CLOSING_REVIEW") && <ClosingReviewConclusion activityEnabled={meState.workspaceCapabilities?.includes("CLOSING_ACTIVITY")} onChanged={refreshStepReview} key={state.activeTenant.tenantId+closingFolderId}
                tenant={state.activeTenant} folder={closingFolderId} active={activePanel==="controls"}
                allowed={state.closingFolder.status!=="ARCHIVED" && !!state.effectiveRoles?.some(r=>["REVIEWER","MANAGER","ADMIN"].includes(r))}/>}
              {activePanel==="controls" && meState.workspaceCapabilities?.includes("MAPPING_REVIEW_FLAGS") && <ReviewMappingFlags key={state.activeTenant.tenantId+closingFolderId} tenant={state.activeTenant} folder={closingFolderId} onOpen={code=>void navigate({pathname:location.pathname,hash:"#mapping"},{state:{folder:closingFolderId,fromReview:true,mappingAccount:code}})}/>}
              <ClosingReviewQueue onRetry={()=>void refreshAfterPosting()} state={returnedFromReviewSource?{kind:"loading"}:state.workpapersState} onOpen={(anchor,doc)=>void navigate({pathname:location.pathname,hash:"#evidence"},{
                state:{folder:closingFolderId,fromReview:true,anchor,doc}
              })}/>
            </div>
          </WorkbenchPanel>

          <WorkbenchPanel activePanel={activePanel} panelId="evidence" unframed>
            <WorkpapersPanel active={activePanel==="evidence"} queueRequest={activePanel==="evidence" && location.state?.folder===closingFolderId && location.state?.queue==="waiting" && currentMapping?.latestImportVersion===location.state.importVersion?location.key:undefined} currency={currentUnit} activityEnabled={meState.workspaceCapabilities?.includes("CLOSING_ACTIVITY")} libraryEnabled={meState.workspaceCapabilities?.includes("DOCUMENT_LIBRARY")}
              activeTenant={state.activeTenant}
              closingFolder={state.closingFolder}
              closingFolderId={state.closingFolder.id}
              effectiveRoles={state.effectiveRoles}
              mapping={state.manualMappingState.kind === "ready" ? state.manualMappingState.projection : null}
              workspaceReads={workspaceReads}
              onReloaded={fresh=>setState(current=>current.kind==="closing_ready" && current.closingFolder.id===closingFolderId && current.activeTenant.tenantId===state.activeTenant.tenantId &&
                (current.workpapersState.kind!=="ready" || ["ready","forbidden","not_found","auth_required"].includes(fresh.kind)) ?
                {...current,workpapersState:fresh,minimalAnnexRefreshRequestId:current.minimalAnnexRefreshRequestId+1}:current)}
              requestedAnchor={location.state?.folder===closingFolderId && typeof location.state.anchor==="string" ? location.state.anchor : null}
              requestedDocument={location.state?.folder===closingFolderId && typeof location.state.doc==="string" ? location.state.doc : null}
              requestedAccount={location.state?.folder === closingFolderId && typeof location.state.accountCode === "string" &&
                state.workpapersState.kind === "ready" && location.state.importVersion === state.workpapersState.workpapers.latestImportVersion
                ? location.state.accountCode : null}
              initialState={state.workpapersState}
              key={`${state.activeTenant.tenantId}-${state.closingFolder.id}`} refreshEpoch={state.workpapersPanelRefreshKey}
            />
          </WorkbenchPanel>

          <WorkbenchPanel activePanel={activePanel} panelId="export" unframed>
            <div className="grid gap-6">
              <ExportAuditPackPanel onCount={setPackCount} activity={meState.workspaceCapabilities?.includes("CLOSING_ACTIVITY")?id=><ClosingActivityPanel tenant={state.activeTenant} folder={closingFolderId} object={{kind:"EXPORT_PACK",id}}/>:undefined}
                review={canReadReview ? {label: confirmedSteps.Revue?.stateLabel ?? "état indisponible", blockers: reviewBlockers, open: () => navigate({pathname:location.pathname,hash:"#controls"})} : undefined}
                revisionPanel={meState.workspaceCapabilities?.includes("CLOSING_REVISION") && activePanel==="export" ? packs=>
                  <ClosingRevisionPanel activityEnabled={meState.workspaceCapabilities?.includes("CLOSING_ACTIVITY")} key={state.activeTenant.tenantId+closingFolderId} tenant={state.activeTenant} folder={closingFolderId}
                    packs={packs} allowed={!!state.effectiveRoles?.some(r=>r==="MANAGER" || r==="ADMIN")}
                    onOpened={()=>{void loadClosingFolderShellState(closingFolderId,state.activeTenant).then(next=>{
                      if(next.kind==="ready")setState(old=>old.kind==="closing_ready" && old.activeTenant.tenantId===state.activeTenant.tenantId &&
                        old.closingFolder.id===closingFolderId?{...old,closingFolder:next.closingFolder}:old);
                    });void refreshAfterPosting();}}/> : undefined}
                requestedPack={activePanel==="export" && location.state?.folder===closingFolderId && typeof location.state.packId==="string" ? location.state.packId : null}
                activeTenant={state.activeTenant}
                closingFolderId={state.closingFolder.id}
                key={`exports-${state.activeTenant.tenantId}-${state.closingFolder.id}`}
                context={{
                  journalRevision:state.financialSummaryState.kind==="ready"?state.financialSummaryState.summary.journalRevision:null,
                  archived:state.closingFolder.status==="ARCHIVED",writable:hasManualMappingWritableRole(state.effectiveRoles),
                  ready:state.controlsState.kind==="ready" ? state.controlsState.controls.readiness==="READY" : null,
                  importVersion:state.controlsState.kind==="ready"?state.controlsState.controls.latestImportVersion:null,
                  taxonomyVersion:state.manualMappingState.kind==="ready"?state.manualMappingState.projection.taxonomyVersion:null,
                  period:formatClosingPeriod(state.closingFolder.periodStartOn,state.closingFolder.periodEndOn)
                }}
                onExportPackCreateSucceeded={handleExportPackCreateSucceeded}
              />


            </div>
          </WorkbenchPanel>

          <WorkbenchPanel activePanel={activePanel} panelId="previews">
            {activePanel==="previews" && <ContextControl panel="previews" state={state.controlsState} toMapping={()=>setActivePanel("mapping")}/>}
            <div className="grid min-w-0 gap-6">
              <div className="grid gap-2">
                <p className="label-eyebrow">Previsualisations financieres</p>
                <h3 className="text-xl font-semibold text-foreground">
                  Previsualisations financieres
                </h3>
                <p className="text-sm text-muted-foreground">
                  Lecture seule. Previsualisations non statutaires. Revue humaine obligatoire
                  avant usage engageant.
                </p>
              </div>
              <div className="grid min-w-0 gap-6">
                <section className="grid min-w-0 gap-6">
                  <div className="grid gap-2">
                    <p className="label-eyebrow">Synthese financiere</p>
                    <h4 className="text-lg font-semibold text-foreground">
                      Previsualisation operationnelle
                    </h4>
                  </div>
                  {currentMapping && summaryVersion != null && !sameMappingVersion && <p role="status">Les comptes et la synthèse portent sur des versions de balance différentes. Actualisez le dossier pour examiner les comptes non affectés.</p>}
                  {currentMapping && currentMapping.summary.unmapped>0 && <details><summary>Comptes non affectés ({currentMapping.summary.unmapped})</summary><p>Balance v{currentMapping.latestImportVersion} · Ces soldes importés restent hors des rubriques affectées.</p><ul>{currentMapping.lines.filter(line=>!currentMapping.mappings.some(m=>m.accountCode===line.accountCode)).map(line=><li key={line.accountCode}><button type="button" onClick={()=>void navigate({pathname:location.pathname,hash:"#mapping"},{state:{folder:closingFolderId,mappingAccount:line.accountCode,fromStatements:true}})}>{line.accountCode} · {line.accountLabel}</button> · {signedAccountBalance(line.debit,line.credit,currentUnit)}</li>)}</ul></details>}
                  <FinancialSummarySlot currency={summaryCurrency} state={state.financialSummaryState} />
                </section>

                <section className="grid min-w-0 gap-6">
                  <div className="grid gap-2">
                    <p className="label-eyebrow">Etats financiers structures</p>
                    <h4 className="text-lg font-semibold text-foreground">
                      Previsualisation structuree
                    </h4>
                  </div>
                  <div className="flex gap-2" role="group" aria-label="État financier">
                    {([["balance","Bilan"],["income","Résultat"],["annex","Annexe"]] as const).map(([id,label])=>
                      <Button type="button" key={id} variant="outline" aria-pressed={statement===id} onClick={()=>setStatement(id)}>{label}</Button>)}
                  </div>
                  <div hidden={statement==="annex"}><FinancialStatementsStructuredSlot
                    statement={statement} sources={{mapping:currentMapping,postings:accountPostings,currency:currentUnit,onAccount:code=>void navigate({pathname:location.pathname,hash:"#mapping"},{state:{folder:closingFolderId,fromStatements:true,mappingAccount:code}}),onJournal:meState.workspaceCapabilities?.includes("JOURNAL_POSTINGS")?(code,id)=>void navigate({pathname:location.pathname,hash:"#bouclement"},{state:{folder:closingFolderId,fromStatements:true,journalAccount:code,journalPosting:id}}):undefined,preferencesTenant:meState.workspaceCapabilities?.includes("WORKSPACE_PREFERENCES")?state.activeTenant:undefined,
                      orderTenant:meState.workspaceCapabilities?.includes("STATEMENT_PRESENTATION_ORDER") && state.closingFolder.status!=="ARCHIVED" && hasManualMappingWritableRole(state.effectiveRoles)?state.activeTenant:undefined,onOrdered:refreshAfterPosting,workpapers:state.workpapersState.kind==="ready"?state.workpapersState.workpapers:null,
                      onOpenAnchor:(anchor,doc)=>void navigate({pathname:location.pathname,hash:"#evidence"},{state:{folder:closingFolderId,fromStatements:true,anchor,doc}})}}                    state={state.financialStatementsStructuredState}
                  /></div>
                </section>
              </div>
              <div hidden={statement!=="annex"}>
              <MinimalAnnexPanel
                activeTenant={state.activeTenant}
                closingFolderId={state.closingFolder.id}
                key={`minimal-annex-${state.activeTenant.tenantId}-${state.closingFolder.id}`}
                postExportPackRefreshRequestId={state.minimalAnnexRefreshRequestId}
                onOpenSource={(kind,code,id)=>{
                  if(kind==="BALANCE_SHEET" || kind==="INCOME_STATEMENT"){setStatement(kind==="BALANCE_SHEET"?"balance":"income");return true;}
                  const items=state.workpapersState.kind==="ready"?state.workpapersState.workpapers.items:[];
                  if (kind==="EXPORT_PACK") {
                    void navigate({pathname:location.pathname,hash:getWorkbenchPanelById("export").href},
                      {state:{folder:closingFolderId,fromStatements:true,packId:id}});return true;
                  }
                  const matches=items.filter(item=>item.isCurrentStructure && (kind==="DOCUMENT"
                    ? (!code || item.anchorCode===code) && item.documents.some(doc=>getReadableDocumentId(doc)===id)
                    : item.anchorCode===code && (!id || item.workpaper?.id===id)));
                  if(matches.length!==1)return false;
                  void navigate({pathname:location.pathname,hash:"#evidence"}, {state:{folder:closingFolderId,fromStatements:true,
                    anchor:matches[0].anchorCode,doc:kind==="DOCUMENT"?id:null}});return true;
                }}
              /></div>
            </div>
          </WorkbenchPanel>

        </section>
      ) : (
        <section className="panel p-6">
          {state.kind === "loading" ? <StateMessage text="chargement dossier" /> : null}
          {state.kind === "auth_required" ? <StateMessage text="authentification requise" /> : null}
          {state.kind === "tenant_context_required" ? (
            <StateMessage text="contexte tenant requis" />
          ) : null}
          {state.kind === "profile_unavailable" ? (
            <StateMessage text="profil indisponible" />
          ) : null}
          {state.kind === "closing_auth_required" ? (
            <StateMessage text="authentification requise" />
          ) : null}
          {state.kind === "closing_forbidden" ? (
            <StateMessage text="acces dossier refuse" />
          ) : null}
          {state.kind === "closing_not_found" ? <StateMessage text="dossier introuvable" /> : null}
          {state.kind === "closing_unavailable" ? (
            <StateMessage text="dossier indisponible" />
          ) : null}
          {state.kind === "closing_tenant_mismatch" ? (
            <StateMessage text="incoherence tenant dossier" />
          ) : null}
        </section>
      )}
    </AppShell>
  );
}

function WorkbenchPanel({
  activePanel,
  children,
  panelId,
  unframed = false
}: {
  activePanel: WorkbenchPanelId;
  children: ReactNode;
  panelId: WorkbenchPanelId;
  unframed?: boolean;
}) {
  const definition = getWorkbenchPanelById(panelId);
  const active = activePanel === panelId;
  const className = unframed
    ? "scroll-mt-28 min-w-0 overflow-x-hidden"
    : "panel scroll-mt-28 min-w-0 overflow-x-hidden p-5";

  return (
    <section
      aria-label={definition.label}
      className={className}
      data-anchor={definition.href.slice(1)}
      hidden={!active}
      id={definition.panelId}
      role="tabpanel"
      tabIndex={active ? 0 : -1}
    >
      {children}
    </section>
  );
}

function OverviewWorkbenchPanel({
  activeTenant,
  model,
  onPanelChange
}: {
  activeTenant: ActiveTenant;
  model: CockpitModel;
  onPanelChange: (panelId: WorkbenchPanelId) => void;
}) {
  const nextActionPanel = getWorkbenchPanelByHref(model.nextAction.href).id;

  return (
    <div className="grid min-w-0 gap-5">
      <div className="grid gap-2">
        <h2 className="text-xl font-semibold text-foreground">Synthèse du dossier</h2>
      </div>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className="min-w-0 rounded-lg border bg-background/80 p-4">
          <div className="grid gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <ClosingFolderStatusPill status={model.closingFolder.status} /><StatusPill label={model.status.label} tone={model.status.tone} />
              <span className="text-sm font-semibold text-foreground">
                {activeTenant.tenantName}
              </span>
            </div>
            <p className="text-sm leading-6 text-muted-foreground">{model.status.detail}</p>
            <details><summary>Informations du dossier</summary><dl className="grid gap-3 sm:grid-cols-2">
              <DetailItem label="Responsable">Non renseigné</DetailItem>
              <DetailItem label="Reference dossier">
                <span>{formatClosingFolderExternalRef(model.closingFolder.externalRef)}</span>
              </DetailItem>
              <DetailItem label="Periode">
                <span className="tabular-nums">
                  {formatClosingPeriod(
                    model.closingFolder.periodStartOn,
                    model.closingFolder.periodEndOn
                  )}
                </span>
              </DetailItem>
            </dl></details>
          </div>
        </section>

        <section className="min-w-0 rounded-lg border bg-muted/20 p-4">
          <div className="grid gap-3">
            <div className="grid gap-1">
              <p className="label-eyebrow">Prochaine action</p>
              <h3 className="text-lg font-semibold text-foreground">{model.nextAction.label}</h3>
            </div>
            <p className="text-sm leading-6 text-muted-foreground">{model.nextAction.detail}</p>
            <div>
              <Button
                onClick={() => {
                  onPanelChange(nextActionPanel);
                }}
                type="button"
              >
                {model.nextAction.label}
              </Button>
            </div>
          </div>
        </section>
      </div>

      <section className="min-w-0 rounded-lg border bg-background/80 p-4">
        <div className="grid gap-3">
          <div className="grid gap-1">
            <p className="label-eyebrow">Points a traiter avant revue</p>
            <h3 className="text-lg font-semibold text-foreground">
              {model.blockers.length === 0 ? "Aucun point prioritaire signale" : "Points a traiter"}
            </h3>
          </div>
          <CockpitBlockerList blockers={model.blockers} onPanelChange={onPanelChange} />
        </div>
      </section>

        <dl className="grid min-w-0 gap-3 lg:grid-cols-3">
          <CockpitFactCard label="Progression du closing" value={model.readySummary} />
          <CockpitFactCard label="Preuves et revue" value={model.evidenceReview} />
          <CockpitFactCard
            label="Disponibilite des previsualisations"
            value={model.previewExport}
          />
        </dl>
    </div>
  );
}

function ClosingCockpit({
  activePanel, model, onPanelChange
}: {
  activePanel: WorkbenchPanelId;
  model: CockpitModel;
  onPanelChange: (panelId: WorkbenchPanelId) => void;
}) {
  return (
    <div aria-label="Parcours du dossier" className="panel workspace-progress">
      <h2 className="sr-only">Étapes du dossier</h2>
      <nav aria-label="Sections du dossier">
        <div role="tablist" aria-label="Panneaux du workbench" className="step-ribbon">
          {model.steps.map((step) => {
            const panel = getWorkbenchPanelByHref(step.href);
            return (
              <button type="button" role="tab" key={panel.id}
                onKeyDown={event => {
                  const tabs = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
                  const i = tabs.indexOf(event.currentTarget);
                  const next = event.key === "ArrowRight" ? (i + 1) % tabs.length :
                    event.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length :
                    event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
                  if (next >= 0) { event.preventDefault(); tabs[next]?.focus(); tabs[next]?.click(); }
                }} id={panel.tabId}
                aria-controls={panel.panelId} aria-label={panel.label}
                aria-selected={panel.id === activePanel}
                onClick={() => onPanelChange(panel.id)}>
                <strong>{panel.label}</strong><StatusPill label={step.stateLabel} tone={step.tone} />
              </button>
            );
          })}
        </div>
      </nav>
      <details className="step-followup">
        <summary>Suivi des étapes</summary>
        <ol aria-label="progression closing">{model.steps.map(step =>
          <li key={step.href}><strong>{getWorkbenchPanelByHref(step.href).label}</strong> · {step.detail}</li>)}</ol>
      </details>
    </div>
  );
}

function CockpitBlockerList({
  blockers,
  onPanelChange
}: {
  blockers: CockpitBlocker[];
  onPanelChange?: (panelId: WorkbenchPanelId) => void;
}) {
  if (blockers.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Aucun point prioritaire signale. Poursuivez la revue du dossier.
      </p>
    );
  }

  return (
    <ul className="grid gap-1.5">
      {blockers.map((blocker) => (
        <li
          className="rounded-md border bg-background/80 px-2 py-1.5"
          key={`${blocker.href}-${blocker.title}`}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <StatusPill
              label={blocker.tone === "error" ? "bloquant" : "a verifier"}
              tone={blocker.tone}
            />
            <button
              className="text-left text-sm font-semibold text-[hsl(var(--text-link))] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => {
                onPanelChange?.(getWorkbenchPanelByHref(blocker.href).id);
              }}
              type="button"
            >
              {blocker.sectionLabel}
            </button>
            <span className="text-sm font-medium text-foreground">{blocker.title}</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{blocker.detail}</p>
        </li>
      ))}
    </ul>
  );
}

function CockpitFactCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-background/80 p-3">
      <dt className="label-eyebrow">{label}</dt>
      <dd className="mt-1.5 text-sm font-semibold text-foreground">{value}</dd>
    </div>
  );
}

function StatusPill({ label, tone }: { label: string; tone: CockpitTone }) {
  const className =
    tone === "success"
      ? "border-success/25 bg-success/10 text-success"
      : tone === "warning"
        ? "border-warning/25 bg-warning/10 text-warning"
        : tone === "error"
          ? "border-error/25 bg-error/10 text-error"
          : tone === "info"
            ? "border-info/25 bg-info/10 text-info"
            : "border-border bg-muted/30 text-muted-foreground";

  return (
    <span
      className={`inline-flex w-fit items-center rounded-full border px-3 py-1 text-xs font-semibold ${className}`}
    >
      {label}
    </span>
  );
}

type ClosingFolderWorkflowStatus = ClosingFolderSummary["status"] | ClosingFolderListItem["status"];

function ClosingFolderStatusPill({ status }: { status: ClosingFolderWorkflowStatus }) {
  if (status === "ARCHIVED") {
    return <StatusPill label="Dossier archive" tone="info" />;
  }

  return <StatusPill label="Dossier en preparation" tone="warning" />;
}

function createCockpitModel(state: ClosingReadyState): CockpitModel {
  const blockers = createCockpitBlockers(state).slice(0, 3);
  const status = createCockpitStatus(state, blockers);
  const nextAction = createCockpitNextAction(state, blockers);

  return {
    blockers,
    closingFolder: state.closingFolder,
    evidenceReview: formatEvidenceReviewSummary(state.workpapersState),
    nextAction,
    previewExport: formatPreviewExportSummary(
      state.financialSummaryState,
      state.financialStatementsStructuredState
    ),
    readySummary: formatReadySummary(state),
    status,
    steps: createCockpitSteps(state)
  };
}

function createCockpitStatus(
  state: ClosingReadyState,
  blockers: CockpitBlocker[]
): CockpitModel["status"] {
  if (state.closingFolder.status === "ARCHIVED") {
    return {
      detail: "Lecture autorisee sur dossier archive ; les actions d'ecriture restent bloquees par le workflow existant.",
      label: "Dossier archive",
      tone: "info"
    };
  }

  if (blockers.some((blocker) => blocker.tone === "error")) {
    return {
      detail: "Un point bloquant doit etre traite avant de conclure la revue humaine.",
      label: "Action requise avant revue",
      tone: "error"
    };
  }

  if (hasLoadingCockpitSurface(state)) {
    return {
      detail: "Les informations du dossier sont en cours de chargement.",
      label: "Chargement des informations du dossier",
      tone: "neutral"
    };
  }

  if (state.controlsState.kind === "ready" && state.controlsState.controls.readiness === "READY") {
    if (
      state.financialSummaryState.kind === "ready" &&
      state.financialStatementsStructuredState.kind === "ready" &&
      state.financialSummaryState.summary.statementState === "PREVIEW_READY" &&
      state.financialStatementsStructuredState.financialStatements.statementState === "PREVIEW_READY"
    ) {
      return {
        detail:
          "Les previsualisations sont disponibles pour revue humaine, mais le dossier reste en preparation et non statutaire.",
        label: "Revue humaine a poursuivre",
        tone: "info"
      };
    }

    return {
      detail: "Les controles sont prets ; verifier les preuves et previsualisations avant tout handoff.",
      label: "Revue a completer",
      tone: "info"
    };
  }

  return {
    detail: "Le dossier est en preparation avec revue humaine requise.",
    label: "Dossier en preparation",
    tone: "warning"
  };
}

function createCockpitNextAction(
  state: ClosingReadyState,
  blockers: CockpitBlocker[]
): CockpitModel["nextAction"] {
  const primaryBlocker = blockers[0];

  if (primaryBlocker !== undefined) {
    return {
      detail: primaryBlocker.detail,
      href: primaryBlocker.href,
      label:
        primaryBlocker.href === "#import-balance"
          ? "Importer une balance"
          : primaryBlocker.href === "#mapping"
            ? "Reprendre le mapping"
            : primaryBlocker.href === "#controls"
              ? "Ouvrir les controles"
              : primaryBlocker.href === "#evidence"
                ? "Continuer les preuves"
                : primaryBlocker.href === "#previews"
                  ? "Ouvrir les previsualisations"
                  : "Voir le point bloquant"
    };
  }

  if (hasLoadingCockpitSurface(state)) {
    return {
      detail: "Attendre la fin du chargement avant de prendre une decision.",
      href: "#vue-closing",
      label: "Suivre le chargement"
    };
  }

  return {
    detail: "Aucun point prioritaire signale. Poursuivez la revue du dossier.",
    href: "#export-review",
    label: "Voir export de revue"
  };
}

function createCockpitBlockers(state: ClosingReadyState): CockpitBlocker[] {
  const blockers: CockpitBlocker[] = [];

  appendSurfaceStateBlocker(blockers, state.controlsState.kind, {
    detail: "Controles indisponibles pour le moment. Reessayez avant de conclure la revue.",
    href: "#controls",
    sectionLabel: "Controles",
    title: "Etat de preparation non exploitable"
  });
  appendSurfaceStateBlocker(blockers, state.manualMappingState.kind, {
    detail: "Le mapping manuel doit etre lisible avant de conclure la couverture du dossier.",
    href: "#mapping",
    sectionLabel: "Mapping",
    title: "Mapping indisponible"
  });

  if (state.controlsState.kind === "ready") {
    const { controls } = state.controlsState;

    if (!controls.latestImportPresent) {
      blockers.push({
        detail: "Aucun import valide n'est disponible. Importer une balance avant mapping et controles.",
        href: "#import-balance",
        sectionLabel: "Import",
        title: "Import balance manquant",
        tone: "error"
      });
    }

    if (controls.mappingSummary.unmapped > 0) {
      blockers.push({
        detail: `${controls.mappingSummary.unmapped} compte(s) restent non mappes sur le dernier import.`,
        href: "#mapping",
        sectionLabel: "Mapping",
        title: "Mapping manuel incomplet",
        tone: "error"
      });
    }

    const failedControl = controls.controls.find((control) => control.status === "FAIL");

    if (failedControl !== undefined && controls.mappingSummary.unmapped === 0) {
      blockers.push({
        detail: "Un controle bloque l'etat de preparation. Ouvrir la section Controles pour le detail metier.",
        href: "#controls",
        sectionLabel: "Controles",
        title: "Preparation bloquee",
        tone: "error"
      });
    }
  }

  if (state.manualMappingState.kind === "ready") {
    const { projection } = state.manualMappingState;

    if (projection.latestImportVersion === null) {
      blockers.push({
        detail: "Le mapping manuel attend un import valide.",
        href: "#import-balance",
        sectionLabel: "Import",
        title: "Import requis pour mapper",
        tone: "error"
      });
    } else if (projection.summary.unmapped > 0) {
      blockers.push({
        detail: `${projection.summary.unmapped} compte(s) attendent une decision humaine de mapping.`,
        href: "#mapping",
        sectionLabel: "Mapping",
        title: "Decisions de mapping a completer",
        tone: "error"
      });
    }
  }

  appendSurfaceStateBlocker(blockers, state.financialSummaryState.kind, {
    detail: "La previsualisation financiere reste bloquee par securite tant que les donnees ne sont pas coherentes.",
    href: "#previews",
    sectionLabel: "Previsualisations",
    title: "Synthese financiere indisponible"
  });
  appendSurfaceStateBlocker(blockers, state.financialStatementsStructuredState.kind, {
    detail: "La previsualisation structuree des etats financiers n'est pas exploitable pour la revue.",
    href: "#previews",
    sectionLabel: "Previsualisations",
    title: "Previsualisation structuree indisponible"
  });
  appendSurfaceStateBlocker(blockers, state.workpapersState.kind, {
    detail: "Les justifications et preuves ne peuvent pas etre evaluees pour le moment.",
    href: "#evidence",
    sectionLabel: "Preuves",
    title: "Justifications indisponibles"
  });

  if (state.workpapersState.kind === "ready") {
    const { summaryCounts } = state.workpapersState.workpapers;
    const documentCounts = getWorkpaperDocumentCounts(state.workpapersState);

    if (summaryCounts.missingCount > 0) {
      blockers.push({
        detail: `${summaryCounts.missingCount} justification(s) courante(s) restent a documenter.`,
        href: "#evidence",
        sectionLabel: "Preuves",
        title: "Justifications a completer",
        tone: "warning"
      });
    }

    if (summaryCounts.staleCount > 0) {
      blockers.push({
        detail: `${summaryCounts.staleCount} justification(s) sont rattachees a une ancienne structure.`,
        href: "#evidence",
        sectionLabel: "Preuves",
        title: "Justifications obsoletes",
        tone: "warning"
      });
    }

    if (documentCounts.unverifiedCount > 0) {
      blockers.push({
        detail: `${documentCounts.unverifiedCount} piece(s) restent a verifier par un reviewer.`,
        href: "#evidence",
        sectionLabel: "Preuves",
        title: "Pieces non verifiees",
        tone: "warning"
      });
    }
  }

  if (
    state.financialSummaryState.kind === "ready" &&
    state.financialStatementsStructuredState.kind === "ready" &&
    (state.financialSummaryState.summary.statementState === "PREVIEW_PARTIAL" ||
      state.financialStatementsStructuredState.financialStatements.statementState === "BLOCKED")
  ) {
    blockers.push({
      detail: "Les previsualisations financieres restent partielles ou bloquees et ne sont pas statutaires.",
      href: "#previews",
      sectionLabel: "Previsualisations",
      title: "Previsualisations a revoir",
      tone: "warning"
    });
  }

  return dedupeCockpitBlockers(blockers);
}

function appendSurfaceStateBlocker(
  blockers: CockpitBlocker[],
  kind: string,
  blocker: Omit<CockpitBlocker, "tone">
) {
  if (kind === "loading" || kind === "ready") {
    return;
  }

  blockers.push({
    ...blocker,
    detail:
      kind === "invalid_payload"
        ? `${blocker.detail} Donnees incoherentes : l'ecran reste bloque par securite.`
        : blocker.detail,
    tone: kind === "invalid_payload" ? "error" : "warning"
  });
}

function dedupeCockpitBlockers(blockers: CockpitBlocker[]) {
  const seenKeys = new Set<string>();
  return blockers.filter((blocker) => {
    const key = `${blocker.href}-${blocker.title}`;

    if (seenKeys.has(key)) {
      return false;
    }

    seenKeys.add(key);
    return true;
  });
}

function createCockpitSteps(state: ClosingReadyState): CockpitStep[] {
  const controls = createControlsStep(state.controlsState);
  return [
    createImportStep(state.controlsState),
    createMappingStep(state.manualMappingState),
    { label: "Bouclement", href: "#bouclement", detail: "Le journal indique les brouillons et leur version de balance.", stateLabel: "à consulter", tone: "neutral" },
    createEvidenceStep(state.workpapersState),
    createPreviewsStep(state.financialSummaryState, state.financialStatementsStructuredState),
    { ...controls, stateLabel: controls.stateLabel === "pret" ? "contrôles prêts" : controls.stateLabel },
    { label: "Export", href: "#export-review", detail: "Consulter les conditions et les générations dans Export.", stateLabel: "à consulter", tone: "neutral" }
  ];
}

function createImportStep(controlsState: ControlsShellState): CockpitStep {
  if (controlsState.kind === "loading") {
    return {
      detail: "Etat import en chargement.",
      href: "#import-balance",
      label: "Import",
      stateLabel: "chargement",
      tone: "neutral"
    };
  }

  if (controlsState.kind !== "ready") {
    return {
      detail: "Etat import indisponible.",
      href: "#import-balance",
      label: "Import",
      stateLabel: controlsState.kind === "invalid_payload" ? "incoherent" : "indisponible",
      tone: controlsState.kind === "invalid_payload" ? "error" : "warning"
    };
  }

  if (!controlsState.controls.latestImportPresent) {
    return {
      detail: "Aucun import valide.",
      href: "#import-balance",
      label: "Import",
      stateLabel: "manquant",
      tone: "error"
    };
  }

  return {
    detail: `Version ${controlsState.controls.latestImportVersion ?? "non renseignee"}`,
    href: "#import-balance",
    label: "Import",
    stateLabel: "pret",
    tone: "success"
  };
}

function createMappingStep(manualMappingState: ManualMappingShellState): CockpitStep {
  if (manualMappingState.kind === "loading") {
    return {
      detail: "Mapping en chargement.",
      href: "#mapping",
      label: "Mapping",
      stateLabel: "chargement",
      tone: "neutral"
    };
  }

  if (manualMappingState.kind !== "ready") {
    return {
      detail: "Mapping indisponible.",
      href: "#mapping",
      label: "Mapping",
      stateLabel: manualMappingState.kind === "invalid_payload" ? "incoherent" : "indisponible",
      tone: manualMappingState.kind === "invalid_payload" ? "error" : "warning"
    };
  }

  const { projection } = manualMappingState;

  if (projection.latestImportVersion === null) {
    return {
      detail: "Import requis avant mapping.",
      href: "#mapping",
      label: "Mapping",
      stateLabel: "en attente",
      tone: "warning"
    };
  }

  if (projection.summary.unmapped > 0) {
    return {
      detail: `${projection.summary.unmapped} compte(s) non mappes.`,
      href: "#mapping",
      label: "Mapping",
      stateLabel: "incomplet",
      tone: "error"
    };
  }

  return {
    detail: `${projection.summary.mapped}/${projection.summary.total} compte(s) mappes.`,
    href: "#mapping",
    label: "Mapping",
    stateLabel: "pret",
    tone: "success"
  };
}

function createControlsStep(controlsState: ControlsShellState): CockpitStep {
  if (controlsState.kind === "loading") {
    return {
      detail: "Etat de preparation en chargement.",
      href: "#controls",
      label: "Revue",
      stateLabel: "chargement",
      tone: "neutral"
    };
  }

  if (controlsState.kind !== "ready") {
    return {
      detail: "Etat de preparation indisponible.",
      href: "#controls",
      label: "Revue",
      stateLabel: controlsState.kind === "invalid_payload" ? "incoherent" : "indisponible",
      tone: controlsState.kind === "invalid_payload" ? "error" : "warning"
    };
  }

  if (controlsState.controls.readiness === "READY") {
    return {
      detail: "Controles prets, revue a completer.",
      href: "#controls",
      label: "Revue",
      stateLabel: "pret",
      tone: "success"
    };
  }

  return {
    detail: "Controles bloquants.",
    href: "#controls",
    label: "Revue",
    stateLabel: "bloque",
    tone: "error"
  };
}

function createPreviewsStep(
  financialSummaryState: FinancialSummaryShellState,
  financialStatementsStructuredState: FinancialStatementsStructuredShellState
): CockpitStep {
  if (
    financialSummaryState.kind === "loading" ||
    financialStatementsStructuredState.kind === "loading"
  ) {
    return {
      detail: "Previsualisations en chargement.",
      href: "#previews",
      label: "États",
      stateLabel: "chargement",
      tone: "neutral"
    };
  }

  if (
    financialSummaryState.kind !== "ready" ||
    financialStatementsStructuredState.kind !== "ready"
  ) {
    return {
      detail: "Previsualisations indisponibles.",
      href: "#previews",
      label: "États",
      stateLabel:
        financialSummaryState.kind === "invalid_payload" ||
        financialStatementsStructuredState.kind === "invalid_payload"
          ? "incoherent"
          : "indisponible",
      tone:
        financialSummaryState.kind === "invalid_payload" ||
        financialStatementsStructuredState.kind === "invalid_payload"
          ? "error"
          : "warning"
    };
  }

  if (
    financialSummaryState.summary.statementState === "PREVIEW_READY" &&
    financialStatementsStructuredState.financialStatements.statementState === "PREVIEW_READY"
  ) {
    return {
      detail: "Non statutaires, pour revue humaine.",
      href: "#previews",
      label: "États",
      stateLabel: "disponibles",
      tone: "success"
    };
  }

  if (
    financialSummaryState.summary.statementState === "NO_DATA" &&
    financialStatementsStructuredState.financialStatements.statementState === "NO_DATA"
  ) {
    return {
      detail: "Aucune previsualisation exploitable.",
      href: "#previews",
      label: "États",
      stateLabel: "aucune",
      tone: "warning"
    };
  }

  return {
    detail: "Previsualisation partielle ou bloquee.",
    href: "#previews",
    label: "États",
    stateLabel: "partiel",
    tone: "warning"
  };
}

function createEvidenceStep(workpapersState: WorkpapersShellState): CockpitStep {
  if (workpapersState.kind === "loading") {
    return {
      detail: "Preuves en chargement.",
      href: "#evidence",
      label: "Justifications",
      stateLabel: "chargement",
      tone: "neutral"
    };
  }

  if (workpapersState.kind !== "ready") {
    return {
      detail: "Preuves indisponibles.",
      href: "#evidence",
      label: "Justifications",
      stateLabel: workpapersState.kind === "invalid_payload" ? "incoherent" : "indisponible",
      tone: workpapersState.kind === "invalid_payload" ? "error" : "warning"
    };
  }

  const { summaryCounts } = workpapersState.workpapers;
  const documentCounts = getWorkpaperDocumentCounts(workpapersState);

  if (summaryCounts.totalCurrentAnchors === 0) {
    return {
      detail: "Aucune rubrique courante a documenter.",
      href: "#evidence",
      label: "Justifications",
      stateLabel: "vide",
      tone: "neutral"
    };
  }

  if (summaryCounts.missingCount > 0 || documentCounts.unverifiedCount > 0) {
    return {
      detail: `${summaryCounts.missingCount} justification(s) manquante(s), ${documentCounts.unverifiedCount} piece(s) non verifiee(s).`,
      href: "#evidence",
      label: "Justifications",
      stateLabel: "a completer",
      tone: "warning"
    };
  }

  return {
    detail: `${summaryCounts.withWorkpaperCount} justification(s), ${documentCounts.verifiedCount} piece(s) verifiee(s).`,
    href: "#evidence",
    label: "Justifications",
    stateLabel: "pret",
    tone: "success"
  };
}

function formatReadySummary(state: ClosingReadyState) {
  const importText =
    state.controlsState.kind === "ready" && state.controlsState.controls.latestImportPresent
      ? `import v${state.controlsState.controls.latestImportVersion ?? "?"}`
      : "import a verifier";
  const mappingText =
    state.manualMappingState.kind === "ready"
      ? `${state.manualMappingState.projection.summary.mapped}/${state.manualMappingState.projection.summary.total} comptes mappes`
      : "mapping a verifier";
  const controlsText =
    state.controlsState.kind === "ready" && state.controlsState.controls.readiness === "READY"
      ? "controles prets"
      : "controles a verifier";

  return `${importText} - ${mappingText} - ${controlsText}`;
}

function formatEvidenceReviewSummary(workpapersState: WorkpapersShellState) {
  if (workpapersState.kind === "loading") {
    return "Justifications et preuves en chargement.";
  }

  if (workpapersState.kind !== "ready") {
    return "Justifications et preuves indisponibles pour le moment.";
  }

  const { summaryCounts } = workpapersState.workpapers;
  const documentCounts = getWorkpaperDocumentCounts(workpapersState);

  return `${summaryCounts.withWorkpaperCount}/${summaryCounts.totalCurrentAnchors} justification(s), ${documentCounts.documentsCount} piece(s), ${summaryCounts.readyForReviewCount} pret(s) pour revue, ${summaryCounts.reviewedCount} revu(s).`;
}

function formatPreviewExportSummary(
  financialSummaryState: FinancialSummaryShellState,
  financialStatementsStructuredState: FinancialStatementsStructuredShellState
) {
  const financialSummaryLabel =
    financialSummaryState.kind === "ready"
      ? formatFinancialSummaryStateLabel(financialSummaryState.summary.statementState)
      : formatShellStateLabel(financialSummaryState.kind);
  const structuredLabel =
    financialStatementsStructuredState.kind === "ready"
      ? formatStructuredPreviewStateLabel(
          financialStatementsStructuredState.financialStatements.statementState
        )
      : formatShellStateLabel(financialStatementsStructuredState.kind);

  return `${financialSummaryLabel} - ${structuredLabel}. Previsualisation non statutaire. Revue humaine requise.`;
}

function getWorkpaperDocumentCounts(workpapersState: Extract<WorkpapersShellState, { kind: "ready" }>) {
  return workpapersState.workpapers.items.reduce(
    (counts, item) => {
      for (const document of item.documents) {
        counts.documentsCount += 1;

        if (document.verificationStatus === "VERIFIED") {
          counts.verifiedCount += 1;
        } else if (document.verificationStatus === "REJECTED") {
          counts.rejectedCount += 1;
        } else {
          counts.unverifiedCount += 1;
        }
      }

      return counts;
    },
    {
      documentsCount: 0,
      rejectedCount: 0,
      unverifiedCount: 0,
      verifiedCount: 0
    }
  );
}

function hasLoadingCockpitSurface(state: ClosingReadyState) {
  return (
    state.controlsState.kind === "loading" ||
    state.manualMappingState.kind === "loading" ||
    state.financialSummaryState.kind === "loading" ||
    state.financialStatementsStructuredState.kind === "loading" ||
    state.workpapersState.kind === "loading"
  );
}

function formatFinancialSummaryStateLabel(state: FinancialSummaryPreview["statementState"]) {
  if (state === "PREVIEW_READY") {
    return "Synthese financiere disponible";
  }

  if (state === "PREVIEW_PARTIAL") {
    return "Synthese financiere partielle";
  }

  return "Synthese financiere sans donnee";
}

function formatStructuredPreviewStateLabel(
  state: StructuredFinancialStatementsPreview["statementState"]
) {
  if (state === "PREVIEW_READY") {
    return "Previsualisation structuree disponible";
  }

  if (state === "BLOCKED") {
    return "Previsualisation structuree bloquee";
  }

  return "Previsualisation structuree sans donnee";
}

function formatShellStateLabel(kind: string) {
  if (kind === "loading") {
    return "chargement";
  }

  if (kind === "invalid_payload") {
    return "donnees incoherentes";
  }

  return "indisponible";
}

type PortfolioView = {query:string; year:string; status:string; sort:string; page:number};
const portfolioViews = new WeakMap<ReadyMeState, PortfolioView>();

function ClosingFoldersSlot({ state, profile, enhanced=false }: { state: EntrypointListState; profile:ReadyMeState; enhanced?:boolean }) {
  const saved = portfolioViews.get(profile);
  const [query,setQuery]=useState(saved?.query??"");
  const [year,setYear]=useState(saved?.year??"");
  const [status,setStatus]=useState(saved?.status??"");
  const [sort,setSort]=useState(saved?.sort??(enhanced?"activity":"service"));
  const [page,setPage]=useState(saved?.page??0);
  useEffect(()=>{
    portfolioViews.set(profile, {query,year,status,sort,page});
  },[profile,query,year,status,sort,page]);
  const filtered = (state.kind==="list_ready"?state.closingFolders:[]).filter(folder =>
    (!status || folder.status === status) && (!year || folder.periodStartOn.startsWith(year)) &&
    [folder.name, folder.externalRef].some(value => value?.toLocaleLowerCase("fr").includes(query.trim().toLocaleLowerCase("fr")))
  );
  if (sort === "name") filtered.sort((a,b) => a.name.localeCompare(b.name, "fr"));
  if (sort === "year") filtered.sort((a,b) => b.periodStartOn.localeCompare(a.periodStartOn));
  const pageCount=Math.max(1,Math.ceil(filtered.length/25));
  const currentPage=Math.min(page,pageCount-1);
  const ids=(sort==="activity"?filtered:filtered.slice(currentPage*25,currentPage*25+25)).map(f=>f.id).join(",");
  const details=usePortfolioDetails(enhanced && state.kind==="list_ready"?state.activeTenant:undefined,ids);
  if(sort==="activity" && details){
    const dates=new Map(details.map(row=>[row.folder.id,row.latestActivityAt?Date.parse(row.latestActivityAt):0]));
    filtered.sort((a,b)=>(dates.get(b.id)??0)-(dates.get(a.id)??0) || a.name.localeCompare(b.name,"fr"));
  }
  const visible=enhanced?filtered.slice(currentPage*25,currentPage*25+25):filtered;

  if (state.kind === "list_loading") {
    return <StateMessage text="chargement dossiers" />;
  }

  if (state.kind === "list_auth_required") {
    return <StateMessage text="authentification requise" />;
  }

  if (state.kind === "list_forbidden") {
    return <StateMessage text="acces dossiers refuse" />;
  }

  if (state.kind === "list_unavailable") {
    return <StateMessage text="dossiers indisponibles" />;
  }

  if (state.kind === "list_empty") {
    return <StateMessage text="aucun dossier de closing" />;
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label htmlFor="portfolio-search">Rechercher un dossier<Input id="portfolio-search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Nom ou référence" /></label>
        <label>Exercice <select value={year} onChange={e => setYear(e.target.value)}><option value="">Tous</option>
          {[...new Set(state.closingFolders.map(f => f.periodStartOn.slice(0,4)))].sort().reverse().map(y => <option key={y}>{y}</option>)}
        </select></label>
        <label>État <select value={status} onChange={e => setStatus(e.target.value)}><option value="">Tous</option>
          <option value="DRAFT">En préparation</option><option value="ARCHIVED">Archivé</option></select></label>
        <label>Tri <select value={sort} onChange={e => setSort(e.target.value)}><option value="service">Ordre du portefeuille</option>
          {enhanced && <option value="activity">Activité récente</option>}<option value="name">Nom</option><option value="year">Exercice</option></select></label>
        {(query || year || status) && <button type="button" onClick={() => { setQuery(""); setYear(""); setStatus(""); }}>Effacer les filtres</button>}
      </div>
      {!filtered.length ? <p role="status">Aucun dossier ne correspond aux critères.</p> :
        <div className="overflow-x-auto"><table className="workspace-table" aria-label="liste dossiers">
          <thead><tr><th>Dossier</th><th>Période</th><th>Statut du dossier</th><th>Référence</th>{enhanced && <><th>Dernière activité</th><th>Blocages</th><th>Prochaine action</th><th>Options</th></>}</tr></thead>
          <tbody>{visible.map(folder => <tr key={folder.id} onClick={event=>{if(!(event.target as HTMLElement).closest("a,button,summary,details") && !window.getSelection()?.toString())event.currentTarget.querySelector("a")?.click();}}>
            <td><Link to={'/closing-folders/' + folder.id}>{folder.name}</Link></td>
            <td>{formatClosingPeriod(folder.periodStartOn,folder.periodEndOn)}</td>
            <td><ClosingFolderStatusPill status={folder.status}/>{folder.archivedAt && <small> · {formatArchivedAt(folder.archivedAt)}</small>}</td>
            <td>{formatClosingFolderExternalRef(folder.externalRef)}</td>{enhanced && <PortfolioCells entry={details?.find(row=>row.folder.id===folder.id)}/>}
          </tr>)}</tbody>
        </table>{enhanced && pageCount>1 && <nav aria-label="Pages du portefeuille"><button type="button" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>Précédente</button> {currentPage+1} / {pageCount} <button type="button" disabled={currentPage===pageCount-1} onClick={()=>setPage(currentPage+1)}>Suivante</button></nav>}</div>}
    </div>
  );
}

function ContextControl({state, panel, toMapping}: {state:ControlsShellState; panel:"import"|"mapping"|"previews"; toMapping:()=>void}) {
  if (state.kind!=="ready") return <p role="status">Contrôle de cette étape indisponible.</p>;
  const code = panel==="import" ? "LATEST_VALID_BALANCE_IMPORT_PRESENT" : "MANUAL_MAPPING_COMPLETE_ON_LATEST_IMPORT";
  const c = state.controls.controls.find(control => control.code===code);
  if (!c) return null;
  return <div className="rounded border px-3 py-2"><strong>{controlLabelByCode[c.code]}</strong> · <ControlStatusBadge status={c.status}/>
    {c.status==="FAIL" && <span>{panel==="import" ? " · Importez une balance valide." : " · Des comptes doivent être affectés."}
      {panel==="previews" && <button type="button" onClick={toMapping}>Corriger les affectations</button>}</span>}</div>;
}

function ControlsSlot({ state, onCorrect }: { state: ControlsShellState; onCorrect:(panel:"import"|"mapping")=>void }) {
  if (state.kind === "loading") {
    return <StateMessage text="chargement controles" />;
  }

  if (state.kind === "auth_required") {
    return <StateMessage text="authentification requise" />;
  }

  if (state.kind === "forbidden") {
    return <StateMessage text="acces controles refuse" />;
  }

  if (state.kind === "not_found") {
    return <StateMessage text="controles introuvables" />;
  }

  if (state.kind === "server_error") {
    return <StateMessage text="erreur serveur controles" />;
  }

  if (state.kind === "network_error") {
    return <StateMessage text="erreur reseau controles" />;
  }

  if (state.kind === "timeout") {
    return <StateMessage text="timeout controles" />;
  }

  if (state.kind === "invalid_payload") {
    return <StateMessage text="payload controles invalide" />;
  }

  if (state.kind === "unexpected") {
    return <StateMessage text="controles indisponibles" />;
  }

  return <ControlsNominalBlocks controls={state.controls} onCorrect={onCorrect}/>;
}

function FinancialSummarySlot({ state,currency }: { state: FinancialSummaryShellState;currency:string|null }) {
  if (state.kind === "loading") {
    return <StateMessage text="chargement synthese financiere" />;
  }

  if (state.kind === "auth_required") {
    return <StateMessage text="authentification requise" />;
  }

  if (state.kind === "forbidden") {
    return <StateMessage text="acces synthese financiere refuse" />;
  }

  if (state.kind === "not_found") {
    return <StateMessage text="synthese financiere introuvable" />;
  }

  if (state.kind === "server_error") {
    return <StateMessage text="erreur serveur synthese financiere" />;
  }

  if (state.kind === "network_error") {
    return <StateMessage text="erreur reseau synthese financiere" />;
  }

  if (state.kind === "timeout") {
    return <StateMessage text="timeout synthese financiere" />;
  }

  if (state.kind === "invalid_payload") {
    return <StateMessage text="payload synthese financiere invalide" />;
  }

  if (state.kind === "bad_request" || state.kind === "unexpected") {
    return <StateMessage text="synthese financiere indisponible" />;
  }

  return <FinancialSummaryNominalBlocks currency={currency} summary={state.summary} />;
}

function FinancialStatementsStructuredSlot({
  state, statement, sources
}: {
  statement:"balance"|"income"|"annex"; sources:SourceNavigation;
  state: FinancialStatementsStructuredShellState;
}) {
  if (state.kind === "loading") {
    return <StateMessage text="chargement previsualisation structuree" />;
  }

  if (state.kind === "auth_required") {
    return <StateMessage text="authentification requise" />;
  }

  if (state.kind === "forbidden") {
    return <StateMessage text="acces etats financiers structures refuse" />;
  }

  if (state.kind === "not_found") {
    return <StateMessage text="etats financiers structures introuvables" />;
  }

  if (state.kind === "server_error") {
    return <StateMessage text="erreur serveur etats financiers structures" />;
  }

  if (state.kind === "network_error") {
    return <StateMessage text="erreur reseau etats financiers structures" />;
  }

  if (state.kind === "timeout") {
    return <StateMessage text="timeout etats financiers structures" />;
  }

  if (state.kind === "invalid_payload") {
    return <StateMessage text="payload etats financiers structures invalide" />;
  }

  if (state.kind === "bad_request" || state.kind === "unexpected") {
    return <StateMessage text="etats financiers structures indisponibles" />;
  }

  return (
    <FinancialStatementsStructuredNominalBlocks
      financialStatements={state.financialStatements} statement={statement} sources={sources}
    />
  );
}

function ImportBalanceStatus({
  closingFolder,
  importState
}: {
  closingFolder: ClosingFolderSummary;
  importState: ImportBalanceState;
}) {
  const archived =
    closingFolder.status === "ARCHIVED" || importState.kind === "conflict_archived";

  if (archived) {
    return <StateMessage text="dossier archive, import impossible" />;
  }

  if (importState.kind === "unconfirmed") return <div role="status"><strong>Résultat de l’import non confirmé.</strong><p>{importState.historyAvailable ? "L’historique a été relu. Vérifiez les versions avant un nouvel aperçu." : "L’historique est indisponible. Rouvrez le dossier pour vérifier la version avant un nouvel aperçu."}</p></div>;

  if (importState.kind === "preview_conflict") return <StateMessage text="Le dossier ou sa base a changé. Relisez l’historique et refaites l’aperçu." />;

  if (importState.kind === "uploading") {
    return <StateMessage text="import balance en cours" />;
  }

  if (importState.kind === "success") {
    return (
      <div aria-live="polite" className="grid gap-3 rounded-lg border bg-background/80 p-4">
        <p className="label-eyebrow">Etat visible</p>
        <p className="text-lg font-semibold text-foreground">balance importee avec succes</p>
        <dl className="grid gap-3 sm:grid-cols-2">
          <MetricItem label="version import" value={String(importState.version)} />
          <MetricItem label="lignes importees" value={String(importState.rowCount)} />
        </dl>
        {importState.refreshWarnings.closingFailed ? (
          <p className="text-sm font-medium text-foreground">rafraichissement dossier impossible</p>
        ) : null}
        {importState.refreshWarnings.controlsFailed ? (
          <p className="text-sm font-medium text-foreground">rafraichissement controles impossible</p>
        ) : null}
        {importState.refreshWarnings.mappingFailed ? (
          <p className="text-sm font-medium text-foreground">rafraichissement mapping impossible</p>
        ) : null}
        {importState.refreshWarnings.financialSummaryFailed ? (
          <p className="text-sm font-medium text-foreground">
            rafraichissement synthese financiere impossible
          </p>
        ) : null}
        {importState.refreshWarnings.financialStatementsFailed ? (
          <p className="text-sm font-medium text-foreground">
            rafraichissement etats financiers impossible
          </p>
        ) : null}
        {importState.refreshWarnings.workpapersFailed ? (
          <p className="text-sm font-medium text-foreground">
            rafraichissement justifications impossible
          </p>
        ) : null}
        {importState.refreshWarnings.importHistoryFailed ? (
          <p className="text-sm font-medium text-foreground">
            rafraichissement historique imports impossible
          </p>
        ) : null}
        {importState.refreshWarnings.importDiffFailed ? (
          <p className="text-sm font-medium text-foreground">
            rafraichissement diff import impossible
          </p>
        ) : null}
        {importState.refreshWarnings.suggestionsFailed ? (
          <p className="text-sm font-medium text-foreground">rafraichissement suggestions impossible</p>
        ) : null}
      </div>
    );
  }

  if (importState.kind === "bad_request") {
    return (
      <div aria-live="polite" className="grid gap-3 rounded-lg border bg-background/80 p-4">
        <p className="label-eyebrow">Etat visible</p>
        <p className="text-lg font-semibold text-foreground">import invalide</p>
        <p className="text-sm font-medium text-foreground">
          Le fichier n'a pas ete importe. Corriger le CSV puis relancer l'import.
        </p>
        <p className="text-sm text-muted-foreground">{importState.message}</p>
        {importState.errors.length > 0 ? (
          <ul className="grid gap-1">
            {importState.errors.map((error, index) => (
              <li className="text-sm text-foreground" key={`${index}-${error.message}`}>
                {formatImportValidationError(error)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  if (importState.kind === "auth_required") {
    return <StateMessage text="authentification requise" />;
  }

  if (importState.kind === "forbidden") {
    return <StateMessage text="acces import refuse" />;
  }

  if (importState.kind === "not_found") {
    return <StateMessage text="dossier introuvable" />;
  }

  if (importState.kind === "server_error") {
    return <StateMessage text="import indisponible cote serveur, reessayer avant la revue" />;
  }

  if (importState.kind === "network_error") {
    return <StateMessage text="import non transmis, verifier la connexion puis reessayer" />;
  }

  if (importState.kind === "timeout") {
    return <StateMessage text="import trop long, reessayer avant de poursuivre" />;
  }

  if (importState.kind === "invalid_payload") {
    return (
      <StateMessage text="import bloque par securite, donnees de retour incoherentes" />
    );
  }

  if (importState.kind === "unexpected") {
    return <StateMessage text="import indisponible" />;
  }

  return null;
}

function ManualMappingSlot({
  flagTenant,activityTenant,currency,requested,papers,onJournal,postings,focusRequest,
  closingFolder,
  effectiveRoles,
  state,
  selectedTargets,
  manualMappingMutationState,
  manualMappingRefreshPending,
  onBatch,
  onWorkpaper,onWorkpaperQueue,
  onAssistance, assistanceSlot,
  onSelectAccount,
  onTargetChange,
  onSave,
  onDelete
}: {
  focusRequest?:string;postings?:PostedAdjustment[]|null;activityTenant?:ActiveTenant;flagTenant?:ActiveTenant; currency?:string|null;requested?:string;papers?:import("../lib/api/workpapers").ClosingWorkpapersReadModel;onJournal?:(code:string)=>void;
  closingFolder: ClosingFolderSummary;
  effectiveRoles: EffectiveRolesHint;
  state: ManualMappingShellState;
  selectedTargets: Record<string, string | undefined>;
  manualMappingMutationState: ManualMappingMutationState;
  manualMappingRefreshPending: boolean;
  onSelectAccount: (code:string|null) => void;
  assistanceSlot: (host:HTMLDivElement|null) => void;
  onAssistance: (code:string) => void;
  onWorkpaperQueue?:(code?:string)=>void;onWorkpaper: (accountCode:string) => void;
  onBatch: (command:BatchMappingCommand) => Promise<BatchMappingOutcome>;
  onTargetChange: (accountCode: string, targetCode: string) => void;
  onSave: (accountCode: string) => void;
  onDelete: (accountCode: string) => void;
}) {
  if (state.kind === "loading") {
    return <StateMessage text="chargement mapping manuel" />;
  }

  if (state.kind === "auth_required") {
    return <StateMessage text="authentification requise" />;
  }

  if (state.kind === "forbidden") {
    return <StateMessage text="acces mapping refuse" />;
  }

  if (state.kind === "not_found") {
    return <StateMessage text="mapping introuvable" />;
  }

  if (state.kind === "server_error") {
    return <><ManualMappingMutationStatus state={manualMappingMutationState}/><StateMessage text="erreur serveur mapping" /></>;
  }

  if (state.kind === "network_error") {
    return <StateMessage text="erreur reseau mapping" />;
  }

  if (state.kind === "timeout") {
    return <StateMessage text="timeout mapping" />;
  }

  if (state.kind === "invalid_payload") {
    return <StateMessage text="mapping bloque par securite, donnees incoherentes" />;
  }

  if (state.kind === "unexpected") {
    return <StateMessage text="mapping indisponible" />;
  }

  const mappingReadOnlyMessage = getManualMappingReadOnlyMessage(
    closingFolder,
    effectiveRoles,
    state.projection
  );
  const writable = isManualMappingWritable(closingFolder, effectiveRoles, state.projection);
  const controlsDisabled = !writable || manualMappingRefreshPending;

  return (
    <div className="grid gap-4">
      <ControlsBlock title="Résumé du mapping">
        <dl className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <MetricItem
            label="version d import"
            value={
              state.projection.latestImportVersion === null
                ? "aucune"
                : String(state.projection.latestImportVersion)
            }
          />
          <MetricItem label="comptes total" value={String(state.projection.summary.total)} />
          <MetricItem label="comptes affectés" value={String(state.projection.summary.mapped)} />
          <MetricItem label="à traiter" value={String(state.projection.summary.unmapped)} />
        </dl>
      </ControlsBlock>

      {mappingReadOnlyMessage !== null ? (
        <p className="text-sm font-medium text-foreground">{mappingReadOnlyMessage}</p>
      ) : null}

      <ManualMappingMutationStatus state={manualMappingMutationState} />

      <ManualMappingWorkspace assistanceSlot={assistanceSlot} activityTenant={activityTenant} focusRequest={focusRequest} onWorkpaperQueue={onWorkpaperQueue} postings={postings} currency={currency} requested={requested} papers={papers} onJournal={onJournal} flagTenant={flagTenant} key={closingFolder.id + "/" + state.projection.latestImportVersion + "/" + state.projection.taxonomyVersion} onSelectAccount={onSelectAccount} onAssistance={onAssistance} onWorkpaper={onWorkpaper} onBatch={onBatch} projection={state.projection} disabled={controlsDisabled} selectedTargets={selectedTargets}
        onChange={onTargetChange} onSave={onSave} onDelete={onDelete}/>
    </div>
  );
}

function ManualMappingMutationStatus({ state }: { state: ManualMappingMutationState }) {
  if (state.kind === "idle") {
    return null;
  }

  if (state.kind === "put_success" || state.kind === "delete_success") {
    return (
      <div aria-live="polite" className="grid gap-2">
        <p className="label-eyebrow">Etat visible</p>
        <p className="text-lg font-semibold text-foreground">
          {state.kind === "put_success"
            ? "mapping enregistre avec succes"
            : "mapping supprime avec succes"}
        </p>
        {state.refreshWarnings.mappingFailed ? (
          <p className="text-sm font-medium text-foreground">rafraichissement mapping impossible</p>
        ) : null}
        {state.refreshWarnings.controlsFailed ? (
          <p className="text-sm font-medium text-foreground">rafraichissement controles impossible</p>
        ) : null}
        {state.refreshWarnings.financialSummaryFailed ? (
          <p className="text-sm font-medium text-foreground">
            rafraichissement synthese financiere impossible
          </p>
        ) : null}
        {state.refreshWarnings.financialStatementsFailed ? (
          <p className="text-sm font-medium text-foreground">
            rafraichissement etats financiers impossible
          </p>
        ) : null}
        {state.refreshWarnings.workpapersFailed ? (
          <p className="text-sm font-medium text-foreground">
            rafraichissement justifications impossible
          </p>
        ) : null}
        {state.refreshWarnings.suggestionsFailed ? (
          <p className="text-sm font-medium text-foreground">rafraichissement suggestions impossible</p>
        ) : null}
      </div>
    );
  }

  return <StateMessage text={formatManualMappingMutationState(state)} />;
}

function ControlsNominalBlocks({ controls, onCorrect }: { controls: ClosingControlsSummary; onCorrect:(panel:"import"|"mapping")=>void }) {
  const [all,setAll] = useState(false);
  const rank = {FAIL:0, NOT_APPLICABLE:1, PASS:2};
  const visible = controls.controls.filter(c=>all || c.status==="FAIL").sort((a,b)=>rank[a.status]-rank[b.status]);
  return (
    <div className="grid gap-4">
      <ControlsBlock title="Resume de preparation">
        <dl className="grid gap-3 md:grid-cols-2">
          <MetricItem
            label="etat de preparation"
            value={controls.readiness === "READY" ? "pret" : "bloque"}
          />
          <MetricItem
            label="dernier import valide"
            value={controls.latestImportPresent ? "present" : "absent"}
          />
          <MetricItem
            label="version d import"
            value={controls.latestImportVersion === null ? "aucune" : String(controls.latestImportVersion)}
          />
          <MetricItem label="comptes total" value={String(controls.mappingSummary.total)} />
          <MetricItem label="comptes mappes" value={String(controls.mappingSummary.mapped)} />
          <MetricItem label="comptes non mappes" value={String(controls.mappingSummary.unmapped)} />
        </dl>
      </ControlsBlock>

      <ControlsBlock title="Controles">
        <div className="flex gap-3"><button type="button" aria-pressed={!all} onClick={()=>setAll(false)}>À traiter</button>
          <button type="button" aria-pressed={all} onClick={()=>setAll(true)}>Tous les contrôles</button></div>
        <div className="overflow-x-auto"><table className="workspace-table"><caption className="sr-only">Contrôles de préparation</caption>
          <thead><tr><th>Objet</th><th>Résultat</th><th>Explication</th><th>Correction</th></tr></thead>
          <tbody>{visible.map(c=><tr key={c.code}><td>{controlLabelByCode[c.code]}</td><td><ControlStatusBadge status={c.status}/></td>
            <td>{c.message}{c.status==="FAIL" && <small className="block">Empêche la préparation des justifications et la génération du pack.</small>}</td><td>{c.status==="FAIL" && <button type="button"
              onClick={()=>onCorrect(c.code==="LATEST_VALID_BALANCE_IMPORT_PRESENT"?"import":"mapping")}>Ouvrir {c.code==="LATEST_VALID_BALANCE_IMPORT_PRESENT"?"l’import":"le mapping"}</button>}</td></tr>)}</tbody>
        </table></div>
        {!visible.length && <p>Aucun contrôle en échec.</p>}
      </ControlsBlock>

      <ControlsBlock title="Prochaine action">
        {controls.nextAction === null ? (
          <p className="text-sm font-medium text-foreground">aucune action requise</p>
        ) : (
          <div className="grid gap-3">
            <p className="text-sm font-semibold text-foreground">
              {nextActionLabelByCode[controls.nextAction.code]}
            </p>
            <dl className="grid gap-3 md:grid-cols-2">
              <MetricItem label="action possible" value={controls.nextAction.actionable ? "oui" : "non"} />

            </dl>
          </div>
        )}
      </ControlsBlock>

      <ControlsBlock title="Comptes non mappes">
        {controls.unmappedAccounts.length === 0 ? (
          <p className="text-sm font-medium text-foreground">aucun compte non mappe</p>
        ) : (
          <div className="min-w-0 overflow-hidden rounded-lg border">
            <table className="w-full table-fixed border-collapse text-left text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="px-4 py-3 font-semibold text-foreground" scope="col">
                    Compte
                  </th>
                  <th className="px-4 py-3 font-semibold text-foreground" scope="col">
                    Libelle
                  </th>
                  <th className="px-4 py-3 font-semibold text-foreground" scope="col">
                    Debit
                  </th>
                  <th className="px-4 py-3 font-semibold text-foreground" scope="col">
                    Credit
                  </th>
                </tr>
              </thead>
              <tbody>
                {controls.unmappedAccounts.map((account) => (
                  <tr className="border-t" key={`${account.accountCode}-${account.accountLabel}`}>
                    <td className="break-all px-4 py-3 font-medium tabular-nums text-foreground">
                      {account.accountCode}
                    </td>
                    <td className="break-words px-4 py-3 text-foreground">{account.accountLabel}</td>
                    <td className="break-words px-4 py-3 tabular-nums text-foreground">{account.debit}</td>
                    <td className="break-words px-4 py-3 tabular-nums text-foreground">{account.credit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ControlsBlock>
    </div>
  );
}

function FinancialSummaryNominalBlocks({ summary,currency }: { summary: FinancialSummaryPreview;currency:string|null }) {
  const money=(v:string)=>formatFinancialAmount(v,currency);
  const previewStateLabel =
    summary.statementState === "NO_DATA"
      ? "aucune donnee"
      : summary.statementState === "PREVIEW_PARTIAL"
        ? "previsualisation partielle"
        : "previsualisation prete";
  const previewStateDetail =
    summary.statementState === "NO_DATA"
      ? "Aucune synthese financiere exploitable pour le moment."
      : summary.statementState === "PREVIEW_PARTIAL"
        ? "Contenu partiel : les montants disponibles restent a revoir avant toute decision."
        : "Synthese financiere disponible pour revue humaine.";

  const previewLines = [
    `etat previsualisation : ${previewStateLabel}`,
    `version d import : ${summary.latestImportVersion === null ? "aucune" : String(summary.latestImportVersion)}`,
    `lignes total : ${summary.coverage.totalLines}`,
    `lignes mappees : ${summary.coverage.mappedLines}`,
    `lignes non mappees : ${summary.coverage.unmappedLines}`,
    `part mappee : ${summary.coverage.mappedShare}`,
    `impact non mappe debit : ${summary.unmappedBalanceImpact.debitTotal}`,
    `impact non mappe credit : ${summary.unmappedBalanceImpact.creditTotal}`,
    `impact non mappe net : ${summary.unmappedBalanceImpact.netDebitMinusCredit}`
  ];

  return (
    <div className="grid gap-4">
      <ReviewNotice
        lines={[
          "Lecture seule. Revue humaine obligatoire avant usage engageant.",
          "Pas un livrable statutaire final. Ne pas utiliser comme depot officiel."
        ]}
        title="Previsualisation non statutaire"
      />

      <ControlsBlock title="Etat et couverture">
        <PreviewStateSummary
          detail={previewStateDetail}
          label="Etat de revue"
          value={previewStateLabel}
        />
        <MetricGrid
          items={[
            {
              label: "Version import",
              value:
                summary.latestImportVersion === null
                  ? "Aucune version disponible"
                  : `Version ${summary.latestImportVersion}`
            },
            { label: "Lignes total", value: String(summary.coverage.totalLines), align: "right" },
            {
              label: "Lignes mappees",
              value: String(summary.coverage.mappedLines),
              align: "right"
            },
            {
              label: "Lignes a mapper",
              value: String(summary.coverage.unmappedLines),
              align: "right"
            },
            {
              label: "Part mappee",
              value: formatDecimalShare(summary.coverage.mappedShare),
              align: "right"
            },
            {
              label: "Impact non mappe debit",
              value: money(summary.unmappedBalanceImpact.debitTotal),
              align: "right"
            },
            {
              label: "Impact non mappe credit",
              value: money(summary.unmappedBalanceImpact.creditTotal),
              align: "right"
            },
            {
              label: "Impact non mappe net",
              value: money(summary.unmappedBalanceImpact.netDebitMinusCredit),
              align: "right"
            }
          ]}
        />
        <LegacyTextCompatibility lines={previewLines} />
        {summary.statementState === "NO_DATA" ? (
          <InlineReviewState text="Aucune previsualisation financiere disponible." />
        ) : null}
      </ControlsBlock>

      {summary.balanceSheetSummary !== null ? (
        <ControlsBlock title="Bilan synthetique">
          <FinancialRows
            rows={[
              { label: "Actifs", value: money(summary.balanceSheetSummary.assets) },
              {
                label: "Passifs",
                value: money(summary.balanceSheetSummary.liabilities)
              },
              {
                label: "Capitaux propres",
                value: money(summary.balanceSheetSummary.equity)
              },
              {
                label: "Resultat de la periode",
                value: money(summary.balanceSheetSummary.currentPeriodResult)
              },
              {
                label: "Total actifs",
                value: money(summary.balanceSheetSummary.totalAssets)
              },
              {
                label: "Total passifs et capitaux propres",
                value: money(summary.balanceSheetSummary.totalLiabilitiesAndEquity)
              }
            ]}
          />
          <LegacyTextCompatibility
            lines={[
              `actifs : ${summary.balanceSheetSummary.assets}`,
              `passifs : ${summary.balanceSheetSummary.liabilities}`,
              `capitaux propres : ${summary.balanceSheetSummary.equity}`,
              `resultat de la periode : ${summary.balanceSheetSummary.currentPeriodResult}`,
              `total actifs : ${summary.balanceSheetSummary.totalAssets}`,
              `total passifs et capitaux propres : ${summary.balanceSheetSummary.totalLiabilitiesAndEquity}`
            ]}
          />
        </ControlsBlock>
      ) : null}

      {summary.incomeStatementSummary !== null ? (
        <ControlsBlock title="Compte de resultat synthetique">
          <FinancialRows
            rows={[
              {
                label: "Produits",
                value: money(summary.incomeStatementSummary.revenue)
              },
              {
                label: "Charges",
                value: money(summary.incomeStatementSummary.expenses)
              },
              {
                label: "Resultat net",
                value: money(summary.incomeStatementSummary.netResult)
              }
            ]}
          />
          <LegacyTextCompatibility
            lines={[
              `produits : ${summary.incomeStatementSummary.revenue}`,
              `charges : ${summary.incomeStatementSummary.expenses}`,
              `resultat net : ${summary.incomeStatementSummary.netResult}`
            ]}
          />
        </ControlsBlock>
      ) : null}
    </div>
  );
}

function FinancialStatementsStructuredNominalBlocks({
  financialStatements, statement, sources
}: {
  statement:"balance"|"income"|"annex"; sources:SourceNavigation;
  financialStatements: StructuredFinancialStatementsPreview;
}) {

  const money = (value:string) => formatFinancialAmount(value,financialStatements.comparison?.current.currency??null);
  const previewStateLabel =
    financialStatements.statementState === "NO_DATA"
      ? "aucune donnee"
      : financialStatements.statementState === "BLOCKED"
        ? "bloquee"
        : "previsualisation prete";
  const previewStateDetail =
    financialStatements.statementState === "NO_DATA"
      ? "Aucune previsualisation structuree exploitable pour le moment."
      : financialStatements.statementState === "BLOCKED"
        ? "Previsualisation structuree bloquee par des elements a completer."
        : "Previsualisation structuree disponible en lecture seule pour revue humaine.";

  const previewLines = [
    `etat previsualisation structuree : ${previewStateLabel}`,
    `version d import : ${financialStatements.latestImportVersion === null ? "aucune" : String(financialStatements.latestImportVersion)}`,
    `lignes total : ${financialStatements.coverage.totalLines}`,
    `lignes mappees : ${financialStatements.coverage.mappedLines}`,
    `lignes non mappees : ${financialStatements.coverage.unmappedLines}`,
    `part mappee : ${financialStatements.coverage.mappedShare}`
  ];

  return (
    <div className="grid gap-4">
      <ReviewNotice
        lines={[
          "Lecture seule. Revue humaine obligatoire avant usage engageant.",
          "Pas un livrable statutaire final. Ne pas utiliser comme depot officiel."
        ]}
        title="Previsualisation structuree non statutaire"
      />

      <ControlsBlock title="Etat de la previsualisation structuree">
        <PreviewStateSummary
          detail={previewStateDetail}
          label="Etat de revue"
          value={previewStateLabel}
        />
        <MetricGrid
          items={[
            {
              label: "Version import",
              value:
                financialStatements.latestImportVersion === null
                  ? "Aucune version disponible"
                  : `Version ${financialStatements.latestImportVersion}`
            },
            {
              label: "Lignes total",
              value: String(financialStatements.coverage.totalLines),
              align: "right"
            },
            {
              label: "Lignes mappees",
              value: String(financialStatements.coverage.mappedLines),
              align: "right"
            },
            {
              label: "Lignes a mapper",
              value: String(financialStatements.coverage.unmappedLines),
              align: "right"
            },
            {
              label: "Part mappee",
              value: formatDecimalShare(financialStatements.coverage.mappedShare),
              align: "right"
            }
          ]}
        />
        <LegacyTextCompatibility lines={previewLines} />
        {financialStatements.statementState === "NO_DATA" ? (
          <InlineReviewState text="Aucune previsualisation structuree disponible." />
        ) : null}
        {financialStatements.statementState === "BLOCKED" ? (
          <InlineReviewState text="Previsualisation structuree bloquee." />
        ) : null}
      </ControlsBlock>

      {financialStatements.statementState === "PREVIEW_READY" ? (
        <>
          <div hidden={statement !== "balance"}><ControlsBlock title="Bilan structure">
            <StatementSourcePanel sources={sources} version={financialStatements.latestImportVersion} folder={financialStatements.closingFolderId} view="balance" taxonomy={financialStatements.taxonomyVersion} revisions={financialStatements.presentationRevisions} comparison={financialStatements.comparison} groups={financialStatements.balanceSheet.groups} />
            <FinancialRows
              rows={[
                {
                  label: "Total actifs",
                  value: money(financialStatements.balanceSheet.totals.totalAssets)
                },
                {
                  label: "Total passifs",
                  value: money(
                    financialStatements.balanceSheet.totals.totalLiabilities
                  )
                },
                {
                  label: "Total capitaux propres",
                  value: money(financialStatements.balanceSheet.totals.totalEquity)
                },
                {
                  label: "Resultat de la periode",
                  value: money(
                    financialStatements.balanceSheet.totals.currentPeriodResult
                  )
                },
                {
                  label: "Total passifs et capitaux propres",
                  value: money(
                    financialStatements.balanceSheet.totals.totalLiabilitiesAndEquity
                  )
                }
              ]}
            />
            <LegacyTextCompatibility
              lines={[
                `total actifs : ${financialStatements.balanceSheet.totals.totalAssets}`,
                `total passifs : ${financialStatements.balanceSheet.totals.totalLiabilities}`,
                `total capitaux propres : ${financialStatements.balanceSheet.totals.totalEquity}`,
                `resultat de la periode : ${financialStatements.balanceSheet.totals.currentPeriodResult}`,
                `total passifs et capitaux propres : ${financialStatements.balanceSheet.totals.totalLiabilitiesAndEquity}`
              ]}
            />
          </ControlsBlock>

          </div><div hidden={statement !== "income"}><ControlsBlock title="Compte de resultat structure">
            <StatementSourcePanel sources={sources} version={financialStatements.latestImportVersion} folder={financialStatements.closingFolderId} view="income" taxonomy={financialStatements.taxonomyVersion} revisions={financialStatements.presentationRevisions} comparison={financialStatements.comparison} groups={financialStatements.incomeStatement.groups} />
            <FinancialRows
              rows={[
                {
                  label: "Total produits",
                  value: money(
                    financialStatements.incomeStatement.totals.totalRevenue
                  )
                },
                {
                  label: "Total charges",
                  value: money(
                    financialStatements.incomeStatement.totals.totalExpenses
                  )
                },
                {
                  label: "Resultat net",
                  value: money(financialStatements.incomeStatement.totals.netResult)
                }
              ]}
            />
            <LegacyTextCompatibility
              lines={[
                `total produits : ${financialStatements.incomeStatement.totals.totalRevenue}`,
                `total charges : ${financialStatements.incomeStatement.totals.totalExpenses}`,
                `resultat net : ${financialStatements.incomeStatement.totals.netResult}`
              ]}
            />
          </ControlsBlock></div>
        </>
      ) : null}
    </div>
  );
}

function ReviewNotice({ title, lines }: { title: string; lines: string[] }) {
  return (
    <aside className="rounded-lg border bg-background/80 p-4" aria-label={title}>
      <div className="grid gap-2">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {lines.map((line) => (
          <p className="text-sm text-muted-foreground" key={line}>
            {line}
          </p>
        ))}
      </div>
    </aside>
  );
}

function PreviewStateSummary({
  detail,
  label,
  value
}: {
  detail: string;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border bg-background/80 p-4">
      <dl className="grid gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="text-right text-sm font-semibold text-foreground">{value}</dd>
        </div>
        <dd className="text-sm text-muted-foreground">{detail}</dd>
      </dl>
    </div>
  );
}

function MetricGrid({
  items
}: {
  items: Array<{ align?: "left" | "right"; label: string; value: string }>;
}) {
  return (
    <dl className="grid min-w-0 gap-3 md:grid-cols-2">
      {items.map((item) => (
        <div className="min-w-0 rounded-lg border bg-background/80 p-4" key={item.label}>
          <dt className="text-sm text-muted-foreground">{item.label}</dt>
          <dd
            className={`mt-2 min-w-0 break-words text-sm font-semibold tabular-nums text-foreground ${
              item.align === "right" ? "text-right" : ""
            }`}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function FinancialRows({
  rows
}: {
  rows: Array<{ code?: string; label: string; value: string }>;
}) {
  return (
    <dl className="grid min-w-0 overflow-hidden rounded-lg border bg-background/80">
      {rows.map((row) => (
        <div
          className="grid min-w-0 gap-2 border-b px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(7rem,max-content)] sm:items-start"
          key={`${row.label}-${row.code ?? ""}`}
        >
          <dt className="min-w-0">
            <span className="block break-words text-sm font-medium text-foreground">
              {row.label}
            </span>
            {row.code !== undefined ? (
              <span className="mt-1 block break-all text-xs text-muted-foreground">
                Reference technique {row.code}
              </span>
            ) : null}
          </dt>
          <dd className="break-words text-left text-sm font-semibold tabular-nums text-foreground sm:text-right">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function InlineReviewState({ text }: { text: string }) {
  return (
    <p className="rounded-lg border bg-background/80 p-4 text-sm font-medium text-foreground">
      {text}
    </p>
  );
}

function LegacyTextCompatibility({ lines }: { lines: string[] }) {
  return (
    <ul className="sr-only" aria-hidden="true">
      {lines.map((line, index) => (
        <li key={`${index}-${line}`}>{line}</li>
      ))}
    </ul>
  );
}

function ControlsBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-lg border bg-muted/20 p-4">
      <div className="grid min-w-0 gap-3">
        <h4 className="text-lg font-semibold text-foreground">{title}</h4>
        {children}
      </div>
    </section>
  );
}

function MetricItem({
  label,
  value,
  mono
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-lg border bg-background/80 p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd
        className={`mt-2 text-sm font-medium tabular-nums text-foreground ${
          mono ? "break-all font-mono" : "break-words"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function ControlStatusBadge({ status }: { status: ControlStatus }) {
  const className =
    status === "PASS"
      ? "border-success/25 bg-success/10 text-success"
      : status === "FAIL"
        ? "border-error/25 bg-error/10 text-error"
        : "border-border bg-background text-muted-foreground";

  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${className}`}
    >
      {status === "FAIL" ? "✕ Bloquant" : status === "PASS" ? "✓ Conforme" : "ⓘ Information"}<span className="sr-only"> · {controlStatusLabelByCode[status]}</span>
    </span>
  );
}

function StateMessage({ text }: { text: string }) {
  return (
    <div aria-live="polite" className="grid gap-2">
      <p className="label-eyebrow">Etat visible</p>
      <p className="text-lg font-semibold text-foreground">{text}</p>
    </div>
  );
}

function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border bg-muted/30 p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-2 min-w-0 break-words text-sm font-medium text-foreground">
        {children}
      </dd>
    </div>
  );
}

function formatClosingPeriod(periodStartOn: string, periodEndOn: string) {
  return `${formatLocalDate(periodStartOn)} au ${formatLocalDate(periodEndOn)}`;
}

function formatClosingFolderExternalRef(externalRef: string | null) {
  return externalRef ?? "aucune";
}

function formatArchivedAt(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return localDateTimeFormatter.format(date);
}

function hasActiveTenant(state: EntrypointRouteState): state is EntrypointListState {
  return "activeTenant" in state;
}

function formatImportBalanceIntro(state: BalanceImportHistoryPanelState) {
  if (state.kind === "ready") {
    if (state.diff.previousVersion === null) {
      return "Import courant et historique disponibles. La comparaison des versions d’import apparaitra apres un nouvel import.";
    }

    return "Import courant, historique et comparaison des versions d’import disponibles pour une revue rapide.";
  }

  if (state.kind === "empty") {
    return "Aucun import balance historise. La comparaison des versions d’import apparaitra apres un nouvel import.";
  }

  if (state.kind === "diff_error" || state.kind === "diff_invalid_payload") {
    return "Import courant et historique disponibles. La comparaison des versions d’import doit etre verifiee avant revue.";
  }

  return "Import courant et historique en cours de verification.";
}

function canWriteManualMapping(state: Extract<ClosingRouteState, { kind: "closing_ready" }>) {
  return isManualMappingWritable(
    state.closingFolder,
    state.effectiveRoles,
    state.manualMappingState.kind === "ready" ? state.manualMappingState.projection : null
  );
}

function isManualMappingWritable(
  closingFolder: ClosingFolderSummary,
  effectiveRoles: EffectiveRolesHint,
  projection: ManualMappingProjection | null
) {
  return (
    projection !== null &&
    closingFolder.status !== "ARCHIVED" &&
    projection.latestImportVersion !== null &&
    hasManualMappingWritableRole(effectiveRoles)
  );
}

function hasManualMappingWritableRole(effectiveRoles: EffectiveRolesHint) {
  return effectiveRoles?.some((role) => manualMappingWritableRoles.has(role)) ?? false;
}

function getManualMappingReadOnlyMessage(
  closingFolder: ClosingFolderSummary,
  effectiveRoles: EffectiveRolesHint,
  projection: ManualMappingProjection
) {
  if (closingFolder.status === "ARCHIVED") {
    return "dossier archive, mapping en lecture seule";
  }

  if (projection.latestImportVersion === null) {
    return "import requis";
  }

  if (!hasManualMappingWritableRole(effectiveRoles)) {
    return "lecture seule";
  }

  return null;
}

function createManualMappingSelectedTargets(projection: ManualMappingProjection) {
  const selectableTargetCodes = getSelectableTargetCodes(projection);

  return Object.fromEntries(
    projection.lines.map((line) => {
      const mapping = findManualMappingForAccount(projection, line.accountCode);
      const selectedTargetCode =
        mapping !== undefined && selectableTargetCodes.has(mapping.targetCode)
          ? mapping.targetCode
          : undefined;

      return [line.accountCode, selectedTargetCode];
    })
  ) as Record<string, string | undefined>;
}

function getSelectableTargetCodes(projection: ManualMappingProjection) {
  return new Set(
    projection.targets.filter((target) => target.selectable).map((target) => target.code)
  );
}

function findManualMappingForAccount(projection: ManualMappingProjection, accountCode: string) {
  return projection.mappings.find((mapping) => mapping.accountCode === accountCode);
}

function mapUploadResultToImportState(
  importState: Exclude<Awaited<ReturnType<typeof uploadBalanceImport>>, { kind: "created" }>
): ImportBalanceState {
  if (importState.kind === "bad_request") {
    return {
      kind: "bad_request",
      message: importState.error.message,
      errors: importState.error.errors
    };
  }

  if (importState.kind === "auth_required") {
    return { kind: "auth_required" };
  }

  if (importState.kind === "forbidden") {
    return { kind: "forbidden" };
  }

  if (importState.kind === "not_found") {
    return { kind: "not_found" };
  }

  if (importState.kind === "conflict_archived") {
    return { kind: "preview_conflict" };
  }

  if (importState.kind === "server_error") {
    return { kind: "server_error" };
  }

  if (importState.kind === "network_error") {
    return { kind: "network_error" };
  }

  if (importState.kind === "timeout") {
    return { kind: "timeout" };
  }

  if (importState.kind === "invalid_payload") {
    return { kind: "invalid_payload" };
  }

  return { kind: "unexpected" };
}

function mapManualMappingMutationResult(
  result:
    | Exclude<Awaited<ReturnType<typeof upsertManualMapping>>, { kind: "success" }>
    | Exclude<Awaited<ReturnType<typeof deleteManualMapping>>, { kind: "success" }>
): ManualMappingMutationState {
  if (result.kind === "bad_request_account_absent") {
    return { kind: "bad_request_account_absent" };
  }

  if (result.kind === "bad_request_target_invalid") {
    return { kind: "bad_request_target_invalid" };
  }

  if (result.kind === "bad_request") {
    return { kind: "bad_request" };
  }

  if (result.kind === "auth_required") {
    return { kind: "auth_required" };
  }

  if (result.kind === "forbidden") {
    return { kind: "forbidden" };
  }

  if (result.kind === "not_found") {
    return { kind: "not_found" };
  }

  if (result.kind === "conflict_archived") {
    return { kind: "conflict_archived" };
  }

  if (result.kind === "conflict_import_required") {
    return { kind: "conflict_import_required" };
  }

  if (result.kind === "conflict_other") {
    return { kind: "conflict_other" };
  }

  if (result.kind === "server_error") {
    return { kind: "server_error" };
  }

  if (result.kind === "network_error") {
    return { kind: "network_error" };
  }

  if (result.kind === "timeout") {
    return { kind: "timeout" };
  }

  if (result.kind === "invalid_payload") {
    return { kind: "invalid_payload" };
  }

  return { kind: "unexpected" };
}

function formatManualMappingMutationState(
  state: Exclude<
    ManualMappingMutationState,
    { kind: "idle" | "put_success" | "delete_success" }
  >
) {
  if (state.kind === "put_submitting") {
    return "enregistrement mapping en cours";
  }

  if (state.kind === "delete_submitting") {
    return "suppression mapping en cours";
  }

  if (state.kind === "bad_request_account_absent") {
    return "compte absent du dernier import";
  }

  if (state.kind === "bad_request_target_invalid") {
    return "target invalide";
  }

  if (state.kind === "bad_request") {
    return "mapping invalide";
  }

  if (state.kind === "auth_required") {
    return "authentification requise";
  }

  if (state.kind === "forbidden") {
    return "acces mapping refuse";
  }

  if (state.kind === "not_found") {
    return "dossier introuvable";
  }

  if (state.kind === "conflict_archived") {
    return "dossier archive, mapping impossible";
  }

  if (state.kind === "conflict_import_required") {
    return "import requis";
  }

  if (state.kind === "conflict_other") {
    return "mapping impossible";
  }

  if (state.kind === "server_error") {
    return "erreur serveur mapping";
  }

  if (state.kind === "network_error") {
    return "erreur reseau mapping";
  }

  if (state.kind === "timeout") {
    return "timeout mapping";
  }

  if (state.kind === "invalid_payload") {
    return "mapping bloque par securite, donnees incoherentes";
  }

  return "mapping indisponible";
}

async function loadInitialBalanceImportHistoryState(
  closingFolderId: string,
  activeTenant: ActiveTenant
): Promise<BalanceImportHistoryPanelState> {
  const versionsState = await loadBalanceImportVersionsShellState(closingFolderId, activeTenant);

  if (versionsState.kind === "invalid_payload") {
    return { kind: "history_invalid_payload" };
  }

  if (versionsState.kind !== "ready") {
    return { kind: "history_error" };
  }

  if (versionsState.versions.length === 0) {
    return { kind: "empty" };
  }

  const currentVersion = versionsState.versions[0]?.version;

  if (currentVersion === undefined) {
    return { kind: "history_invalid_payload" };
  }

  const diffState = await loadBalanceImportDiffPreviousShellState(
    closingFolderId,
    currentVersion,
    activeTenant
  );

  return combineBalanceImportHistoryState(versionsState.versions, currentVersion, diffState);
}

async function refreshBalanceImportHistoryAfterImport(
  closingFolderId: string,
  activeTenant: ActiveTenant,
  importedVersion: number
): Promise<{
  state: BalanceImportHistoryPanelState;
  versionsSucceeded: boolean;
  diffSucceeded: boolean;
}> {
  const [versionsState, diffState] = await Promise.all([
    loadBalanceImportVersionsShellState(closingFolderId, activeTenant),
    loadBalanceImportDiffPreviousShellState(closingFolderId, importedVersion, activeTenant)
  ]);

  if (versionsState.kind === "invalid_payload") {
    return {
      state: { kind: "history_invalid_payload" },
      versionsSucceeded: false,
      diffSucceeded: diffState.kind === "ready"
    };
  }

  if (versionsState.kind !== "ready") {
    return {
      state: { kind: "history_error" },
      versionsSucceeded: false,
      diffSucceeded: diffState.kind === "ready"
    };
  }

  return {
    state: combineBalanceImportHistoryState(versionsState.versions, importedVersion, diffState),
    versionsSucceeded: true,
    diffSucceeded: diffState.kind === "ready"
  };
}

function combineBalanceImportHistoryState(
  versions: BalanceImportVersionSummary[],
  requestedVersion: number,
  diffState: BalanceImportDiffState
): BalanceImportHistoryPanelState {
  if (diffState.kind === "invalid_payload") {
    return {
      kind: "diff_invalid_payload",
      versions,
      requestedVersion
    };
  }

  if (diffState.kind !== "ready") {
    return {
      kind: "diff_error",
      versions,
      requestedVersion
    };
  }

  return {
    kind: "ready",
    versions,
    diff: diffState.diff
  };
}

function updateImportSuccessRefreshWarnings(
  importState: ImportBalanceState,
  requestId: number,
  refreshWarnings: ImportRefreshWarnings
) {
  if (importState.kind !== "success" || importState.requestId !== requestId) {
    return importState;
  }

  return {
    ...importState,
    refreshWarnings: {
      ...importState.refreshWarnings,
      ...refreshWarnings
    }
  };
}

function isBalanceImportCoherent(
  balanceImport: { closingFolderId: string },
  routeClosingFolderId: string,
  closingFolder: ClosingFolderSummary
) {
  return (
    balanceImport.closingFolderId === routeClosingFolderId &&
    balanceImport.closingFolderId === closingFolder.id
  );
}

function formatImportValidationError(error: BalanceImportValidationError) {
  if (error.line !== null && error.field !== null) {
    return `ligne ${error.line} - ${error.field} : ${error.message}`;
  }

  if (error.line !== null) {
    return `ligne ${error.line} : ${error.message}`;
  }

  if (error.field !== null) {
    return `${error.field} : ${error.message}`;
  }

  return error.message;
}

type SessionCoordinator = ReturnType<typeof createSessionCoordinator>;

function SessionBoundary({ coordinator, closing = false }: {
  coordinator: SessionCoordinator;
  closing?: boolean;
}) {
  const snapshot = useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot);
  const location = useLocation();
  const navigate = useNavigate();
  const blocker=useBlocker(({currentLocation,nextLocation})=>currentLocation.pathname!==nextLocation.pathname && !mayLeaveWorkspace());
  useEffect(()=>{if(blocker.state==="blocked")blocker.reset();},[blocker]);
  const statusRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    coordinator.setReturnPath(location.search || !workbenchPanels.some(panel => panel.href === location.hash) ? `${location.pathname}${location.search}${location.hash}` : location.pathname);
  }, [coordinator, location.pathname, location.search, location.hash]);

  useEffect(() => {
    void coordinator.initialize();
  }, [coordinator]);

  useEffect(() => {
    if (snapshot.mode === "EXPIRED" || snapshot.mode === "FORBIDDEN" ||
        snapshot.mode === "LOGOUT_UNCONFIRMED") {
      statusRef.current?.focus();
    }
  }, [snapshot.mode]);

  async function login(actorKey: string) {
    await coordinator.login(actorKey);
    if (coordinator.getSnapshot().mode === "SESSION_READY") {
      void navigate(coordinator.getReturnPath(), { replace: true });
    }
  }

  const meState = snapshot.meState;
  const memberships=meState && (meState.kind==="ready" || meState.kind==="tenant_context_required") ? meState.memberships : undefined;
  const selector=memberships && (memberships.length>1 || meState?.kind==="tenant_context_required") && <label>Fiduciaire<select value={meState?.kind==="ready"?meState.activeTenant.tenantId:""} onChange={e=>{const next=e.target.value;if(!next || !mayLeaveWorkspace())return;void coordinator.chooseTenant(next).then(()=>navigate("/",{replace:true}));}}><option value="" disabled>Choisir une fiduciaire</option>{memberships.map(m=><option key={m.tenantId} value={m.tenantId}>{m.tenantName}</option>)}</select></label>;
  if ((snapshot.mode === "SESSION_READY" || snapshot.mode === "LEGACY_PROXY_TRANSITION") &&
      meState?.kind === "ready") {
    const sessionActions = snapshot.mode === "SESSION_READY" || selector ? (
      <div className="actor-menu">
        <details><summary title={meState.displayName ?? "Profil"}>{meState.displayName && <span className="actor-initials" aria-hidden="true">{meState.displayName.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase()}</span>}{meState.displayName?.split(" ")[0] ?? "Profil"}</summary><p className="min-w-0 break-words">
          Session connectée{meState.displayName ? ` · ${meState.displayName}` : ""}
          {meState.effectiveRoles?.length ? ` · ${meState.effectiveRoles.join(", ")}` : ""}
        </p>{selector}</details>
        {snapshot.mode==="SESSION_READY" && <Button type="button" variant="outline" onClick={() => {if(mayLeaveWorkspace())void coordinator.logout();}}>
          Déconnexion
        </Button>}
      </div>
    ) : null;

    return closing ? (
      <ClosingFolderRoute key={`${snapshot.generation}:${location.pathname}`} meState={meState} sessionActions={sessionActions} />
    ) : (
      <ClosingFoldersEntrypointRoute key={snapshot.generation} meState={meState} sessionActions={sessionActions} />
    );
  }

  const busy = snapshot.mode === "INITIALIZING" || snapshot.mode === "AUTHENTICATING" ||
    snapshot.mode === "LOGGING_OUT";
  const legacy = snapshot.mode === "LEGACY_PROXY_TRANSITION";
  const title = snapshot.mode === "EXPIRED" ? "Session expirée"
    : snapshot.mode === "FORBIDDEN" ? "Accès refusé"
    : snapshot.mode === "LOGOUT_UNCONFIRMED" ? "Déconnexion non confirmée"
    : snapshot.mode === "AUTHENTICATING" ? "Connexion en cours"
    : snapshot.mode === "LOGGING_OUT" ? "Déconnexion en cours"
    : snapshot.mode === "ANONYMOUS" ? "Se connecter"
    : snapshot.mode === "CONTEXT_REQUIRED" ? "contexte tenant requis"
    : busy ? "Initialisation de la session"
    : legacy && meState?.kind === "auth_required" ? "authentification requise"
    : legacy && meState?.kind === "tenant_context_required" ? "contexte tenant requis"
    : "profil indisponible";

  return (
    <AppShell
      eyebrow="Accès au closing"
      title={closing ? "Dossier de closing" : "Dossiers de closing"}
      description="Connectez-vous pour retrouver votre contexte de travail."
      breadcrumb={[{ label: "Dossiers de closing" }]}
      sidebarItems={[{ href: "/", label: "Dossiers" }]}
      actionZone={<p className="text-sm text-muted-foreground">{busy ? "Veuillez patienter." : "Accès au dossier contrôlé par le serveur."}</p>}
    >
      <section className="panel grid min-w-0 gap-4 p-6" aria-busy={busy} aria-labelledby="session-status-title">
        <h2 id="session-status-title" ref={statusRef} tabIndex={-1} className="text-xl font-semibold outline-offset-4">
          {title}
        </h2>
        <div role="status" aria-live="polite">
          {busy ? <p>{closing ? "chargement du contexte dossier" : "chargement dossiers"}</p> : null}
          {snapshot.mode === "EXPIRED" ? <p>Votre session a expiré. Reconnectez-vous pour poursuivre.</p> : null}
          {snapshot.mode === "FORBIDDEN" ? <p>Vous ne disposez pas de l’accès demandé.</p> : null}
          {snapshot.mode === "LOGOUT_UNCONFIRMED" ? <p>Le contexte local est effacé. La fermeture côté serveur n’a pas pu être confirmée.</p> : null}
          {snapshot.error ? <p>{sessionErrorMessage(snapshot.error)}</p> : null}
          {snapshot.mode === "ANONYMOUS" && snapshot.oidcLoginAvailable &&
            new URLSearchParams(location.search).get("login") === "failed" ?
            <p>La connexion a été refusée. Réessayez.</p> : null}
          {legacy && meState?.kind === "profile_unavailable" && meState.reason ? <p>{sessionErrorMessage(meState.reason)}</p> : null}
          {legacy && meState?.kind === "auth_required" ? <p>La connexion locale n’est pas disponible dans cette configuration.</p> : null}
        </div>
        {snapshot.mode === "ANONYMOUS" && snapshot.oidcLoginAvailable ? (
          <Button asChild className="justify-self-start">
            <a href={`/oauth2/authorization/google?returnPath=${encodeURIComponent(safeReturnPath(`${location.pathname}${location.search}${location.hash}`))}`}>
              Se connecter avec Google
            </a>
          </Button>
        ) : null}
        {snapshot.mode === "ANONYMOUS" && snapshot.localLoginAvailable ? (
          <div className="flex flex-wrap gap-3" aria-label="Choix de connexion locale">
            {snapshot.actors.map((actor, index) => (
              <Button key={index} type="button" onClick={() => void login(actor.actorKey)}>
                {actor.displayLabel}
              </Button>
            ))}
            {snapshot.actors.length === 0 ? <p>Aucun accès local disponible.</p> : null}
          </div>
        ) : null}
        {snapshot.mode === "EXPIRED" ? (
          <Button type="button" className="justify-self-start" onClick={() => void coordinator.retry()}>Se reconnecter</Button>
        ) : null}
        {(snapshot.mode==="CONTEXT_REQUIRED" || legacy) && selector}
        {snapshot.mode === "CONTEXT_REQUIRED" ? (
          <Button type="button" variant="outline" className="justify-self-start" onClick={() => void coordinator.logout()}>Déconnexion</Button>
        ) : null}
        {snapshot.mode === "ERROR" || snapshot.mode === "FORBIDDEN" || snapshot.mode === "LOGOUT_UNCONFIRMED" ? (
          <Button type="button" className="justify-self-start" onClick={() => void coordinator.retry()}>Réessayer</Button>
        ) : null}
      </section>
    </AppShell>
  );
}

function sessionErrorMessage(error: string): string {
  switch (error.toLowerCase()) {
    case "network_error": return "Connexion réseau indisponible.";
    case "timeout": return "Le serveur n’a pas répondu dans le délai prévu.";
    case "server_error": return "Le serveur est momentanément indisponible.";
    case "not_found": return "Le contexte demandé est indisponible.";
    case "forbidden":
    case "access_denied": return "L’accès demandé est refusé.";
    case "access_revoked": return "Votre accès a été révoqué.";
    case "csrf_rejected": return "La session doit être actualisée avant une nouvelle action.";
    case "authentication_failed": return "La connexion demandée a été refusée.";
    case "capability_unavailable": return "La connexion n’est pas disponible dans cette configuration.";
    default: return "La réponse du serveur ne permet pas de poursuivre.";
  }
}

function createRouteDefinitions(coordinator: SessionCoordinator) {
  return [
    { path: "/", element: <SessionBoundary coordinator={coordinator} /> },
    { path: "/closing-folders/:closingFolderId", element: <SessionBoundary coordinator={coordinator} closing /> }
  ];
}

function bindSession<T extends { dispose(): void }>(router: T, coordinator: SessionCoordinator) {
  const disposeRouter = router.dispose.bind(router);
  return Object.assign(router, {
    sessionCoordinator: coordinator,
    dispose() {
      coordinator.dispose();
      disposeRouter();
    }
  });
}

function createAppBrowserRouter() {
  const witness = qualificationWindow();
  const coordinator = createSessionCoordinator(witness?.request);
  witness?.attach(coordinator);
  coordinator.install();
  return bindSession(createBrowserRouter(createRouteDefinitions(coordinator)), coordinator);
}

export const browserRouter = createAppBrowserRouter();

export function createAppMemoryRouter(initialEntries: string[]) {
  const coordinator = createSessionCoordinator();
  coordinator.install();
  return bindSession(createMemoryRouter(createRouteDefinitions(coordinator), { initialEntries }), coordinator);
}
