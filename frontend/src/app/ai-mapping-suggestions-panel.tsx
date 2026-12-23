import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import type {
  MappingSuggestion,
  MappingSuggestionDecision,
  MappingSuggestionDecisionRequest,
  MappingSuggestionDecisionResult,
  MappingSuggestionDecisionState,
  MappingSuggestionError,
  MappingSuggestionsReadModel,
  MappingSuggestionsShellState,
  MappingSuggestionsState
} from "../lib/api/mapping-suggestions";
import {
  generateMappingSuggestionDecisionIdempotencyKey,
  readDecisionReceipt,loadMappingSuggestionsShellState,
  recordMappingSuggestionDecision
} from "../lib/api/mapping-suggestions";
import type {
  MappingSuggestionV2,
  MappingSuggestionsV2ReadModel,
  MappingSuggestionsV2ShellState
} from "../lib/api/mapping-suggestions-v2";
import { deriveMappingSuggestionV2UserMessage, loadMappingSuggestionsV2ShellState, requestLocalMappingSuggestion } from "../lib/api/mapping-suggestions-v2";
import type { ActiveTenant } from "../lib/api/me";
import { isAgentMissionEnabled, isMappingLocalInferenceEnabled, isMappingSuggestionsV2LocalSimulationEnabled } from "../lib/local-feature-flags";
import { captureSessionGuard } from "../lib/api/http";
import { MissionHttpError, assignmentAccounts, assignmentFolder, listMissions, startMission, decideMission, missionOpen, type MissionAction, type MissionView } from "../lib/api/agent-missions";

export type AiMappingSuggestionReviewTarget = {
  code: string;
  label: string;
  selectable: boolean;
  deprecated?: boolean;
};

const AssistanceAccount = createContext<string|null>(null);

type AiMappingSuggestionsPanelProps = {
  accountCode?: string|null;
  sharedMissions?: boolean;
  missionWritable?: boolean;
  onReadMissionMapping?: () => Promise<ManualMappingRefreshWarnings>;
  activeTenant: ActiveTenant;
  closingFolderId: string;
  selectableTargets?: AiMappingSuggestionReviewTarget[];
  suggestionsRefreshRequestId?: number;
  onManualMappingMutationConfirmed?: () =>
    | Promise<ManualMappingRefreshWarnings | void>
    | ManualMappingRefreshWarnings
    | void;
  onSuggestionsRefreshSettled?: (requestId: number, succeeded: boolean) => void;
};

export type ManualMappingRefreshWarnings = {
  mappingFailed?: boolean;
  controlsFailed?: boolean;
  financialSummaryFailed?: boolean;
  financialStatementsFailed?: boolean;
  workpapersFailed?: boolean;
  suggestionsFailed?: boolean;
};

type MappingSuggestionV2EvidenceCode = "ACCOUNT_LABEL" | "TARGET_TAXONOMY";
type MappingSuggestionV2Outcome = MappingSuggestionV2["outcome"];

const stateLabels: Record<MappingSuggestionsState, string> = {
  DISABLED:
    "Suggestions desactivees pour cette demo locale. Aucune suggestion n'est generee. Continuez avec le mapping manuel.",
  NO_IMPORT:
    "Import balance requis avant une aide de mapping. Le mapping manuel reste disponible.",
  READY: "Suggestions pretes pour revue humaine. Aucune decision automatique.",
  PARTIAL:
    "Suggestions partielles a revoir. Le mapping manuel reste la reference.",
  ARCHIVED_READ_ONLY:
    "Dossier archive : suggestions consultables uniquement. Aucune decision automatique.",
  UNAVAILABLE:
    "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.",
  TIMEOUT:
    "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.",
  INVALID_MODEL_OUTPUT:
    "Suggestions non exploitables pour le moment. Le mapping manuel reste utilisable.",
  INSUFFICIENT_EVIDENCE:
    "Preuves insuffisantes pour preparer des suggestions. Continuez avec le mapping manuel."
};

const inferenceSourceLabels: Record<string, string> = {
  SIMULATOR: "simulateur local", OPENAI_EU: "OpenAI Europe", OPENAI_GLOBAL: "OpenAI Global"
};

const mappingSuggestionsV2SimulationBanner = "Simulation locale — aucune IA externe active.";
const mappingSuggestionsV2UnavailableMessage =
  "Simulation locale indisponible. L’affectation manuelle reste disponible.";
const manualMappingTableHref = "#manual-mapping-table-title";
const mappingSuggestionV2OutcomeOrder = [
  "SUGGESTION",
  "ABSTENTION",
  "PRECONDITION_BLOCK",
  "POLICY_BLOCK",
  "TECHNICAL_DEGRADATION"
] as const satisfies readonly MappingSuggestionV2Outcome[];
const mappingSuggestionV2OutcomeDetailLabels: Record<MappingSuggestionV2Outcome, string> = {
  SUGGESTION: "Proposition à vérifier",
  ABSTENTION: "Aucune proposition",
  PRECONDITION_BLOCK: "Affectation manuelle à utiliser",
  POLICY_BLOCK: "Hors périmètre local",
  TECHNICAL_DEGRADATION: "Simulation indisponible"
};
const mappingSuggestionV2OutcomeSummaryLabels: Record<MappingSuggestionV2Outcome, string> = {
  SUGGESTION: "Propositions à vérifier",
  ABSTENTION: "Sans proposition",
  PRECONDITION_BLOCK: "Affectations manuelles",
  POLICY_BLOCK: "Hors périmètre",
  TECHNICAL_DEGRADATION: "Indisponibles"
};

type DecisionReviewState =
  | { kind: "idle" }
  | { kind: "submitting"; decision: MappingSuggestionDecision }
  | {
      kind: "success";
      result: MappingSuggestionDecisionResult;
      refreshSuggestionsFailed: boolean;
      manualMappingRefreshWarnings: ManualMappingRefreshWarnings;
    }
  | (Exclude<MappingSuggestionDecisionState, { kind: "success" }> & {
      decision: MappingSuggestionDecision;
    });

type StoredDecision = {key:string;request:MappingSuggestionDecisionRequest;retry:boolean};
type PendingOperations = {current:()=>boolean;mission:{current:string|null};decisions:Map<string,StoredDecision>};
const pendingByProfile = new WeakMap<ActiveTenant,Map<string,PendingOperations>>();
function folderOperations(tenant:ActiveTenant,folder:string) {
  let byFolder=pendingByProfile.get(tenant);
  if(!byFolder){byFolder=new Map();pendingByProfile.set(tenant,byFolder);}
  let pending=byFolder.get(folder);
  if(!pending || !pending.current()){pending={current:captureSessionGuard(),mission:{current:null},decisions:new Map()};byFolder.set(folder,pending);}
  return pending;
}

type DecisionAttempt = {
  canonicalPayload: string;
  idempotencyKey: string;
};

export function AiMappingSuggestionsPanel(props: AiMappingSuggestionsPanelProps) {
  return <AssistanceAccount.Provider value={props.accountCode ?? null}><AssistanceSource {...props}/></AssistanceAccount.Provider>;
}

function AssistanceSource(props: AiMappingSuggestionsPanelProps) {
  const historicalFolder = props.closingFolderId === "00480000-0000-4000-8000-000000000004";
  if (props.sharedMissions && props.accountCode && assignmentAccounts.some(code => code === props.accountCode)) {
    return <AgentMissionPanel key={props.activeTenant.tenantId + props.closingFolderId + props.accountCode} {...props} account={props.accountCode} />;
  }
  if (isAgentMissionEnabled() && (historicalFolder || props.closingFolderId === assignmentFolder)) {
    const account = props.accountCode ?? (historicalFolder ? "1000" : null);
    if (!account || !(historicalFolder ? account === "1000" : assignmentAccounts.some(code => code === account))) {
      return <p>Choisissez un compte du dossier de démonstration pour consulter son assistance.</p>;
    }
    return <AgentMissionPanel key={props.activeTenant.tenantId + props.closingFolderId + account} {...props} account={account} />;
  }
  if (isMappingLocalInferenceEnabled() && props.closingFolderId === "00480000-0000-4000-8000-000000000004") {
    return <LocalInferencePanel key={`${props.activeTenant.tenantId}/${props.closingFolderId}/${props.suggestionsRefreshRequestId ?? 0}`} {...props} />;
  }
  if (isMappingSuggestionsV2LocalSimulationEnabled()) {
    return <AiMappingSuggestionsV2Panel {...props} />;
  }

  return <AiMappingSuggestionsV1Panel {...props} />;
}

const missionLabels = {
  RUNNING: "Mission en cours", WAITING: "En attente de votre décision", AGREED: "Accord enregistré sans affectation",
  APPLIED: "Affectation enregistrée à la décision", REJECTED: "Proposition rejetée", CANCELLED: "Mission annulée", EXPIRED: "Délai de mission dépassé",
  INTERRUPTED: "Étape interrompue", UNKNOWN_RESULT: "Inférence interrompue — résultat inconnu",
  UNAVAILABLE: "Suggestion indisponible", STALE: "Contexte modifié depuis la proposition", ABSTAINED: "Aucune proposition"
};
const eventLabels: Record<string, string> = {
  ACCEPT: "Cible proposée appliquée", CORRECT: "Cible corrigée appliquée", REJECT: "Proposition rejetée",
  ABSTAINED_AMBIGUOUS_TARGET: "Abstention · plusieurs rubriques possibles",
  ABSTAINED_INSUFFICIENT_EVIDENCE: "Abstention · preuves insuffisantes",
  STARTED: "Lancement", READ_FREE_ACCOUNT_V1: "Lecture de la ligne libre · v1",
  READ_TARGET_CATALOG_V1: "Lecture des rubriques admissibles · v1", SIMULATOR_RESERVED: "Autorisation du simulateur réservée",
  AWAITING_DECISION: "Proposition enregistrée", AGREED: "Accord sans affectation", REJECTED: "Rejet",
  CANCELLED: "Annulation", EXPIRED: "Expiration", STALE: "Contexte périmé", NO_SIMULATOR_GRANT: "Autorisation de simulation indisponible",
  CONSUMED_NO_RECEIPT: "Autorisation consommée, reçu absent", RECEIPT_WITHOUT_DURABLE_RESULT: "Reçu retrouvé, proposition non enregistrée",
  UNVERIFIED_CONSUMPTION: "Consommation indéterminée", INTERRUPTED_BEFORE_INFERENCE: "Arrêt avant l’inférence",
  INTERRUPTED_BEFORE_CONSUMPTION: "Arrêt avant consommation", SIMULATOR_TIMEOUT: "Délai du simulateur dépassé"
};
function missionEventLabel(action: string) {
  for (const [prefix, label] of [["EXPIRED_", "Expiration"], ["CANCELLED_", "Annulation"]]) {
    if (action.startsWith(prefix)) {
      const reason = action.slice(prefix.length);
      return label + " · " + (eventLabels[reason] ?? reason) +
        (reason === "INTERRUPTED_BEFORE_CONSUMPTION" ? "" : " · résultat inconnu");
    }
  }
  return eventLabels[action] ?? action;
}
function AgentMissionPanel(props: AiMappingSuggestionsPanelProps & { account: string }) {
  const { activeTenant, closingFolderId, account, selectableTargets = [], missionWritable = true, sharedMissions, onReadMissionMapping } = props;
  const [outsideScope, setOutsideScope] = useState(false);
  const [corrections, setCorrections] = useState<Record<string, string>>({});
  const verifyMapping = useRef(onReadMissionMapping);
  verifyMapping.current = onReadMissionMapping;
  const [views, setViews] = useState<MissionView[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [starting, setStarting] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const mounted = useRef(false);
  const startLock = useRef(false);
  const pendingMission=folderOperations(activeTenant,closingFolderId + "/" + account).mission;
  const confirmed = useRef(new Set<string>());
  const submitted = useRef<{ id: string; revision: number } | null>(null);
  const reconciling=useRef(false);
  const readAfterCommand = useRef<() => Promise<void>>();
  const decisionLock = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    let timer: number;
    const current = captureSessionGuard();
    let sequence = 0;
    async function refresh(afterCommand = false) {
      const request = ++sequence;
      const outdated = () => request !== sequence || !current();
      try {
        const data = await listMissions(activeTenant, closingFolderId, account);
        if (outdated() || (cancelled && !afterCommand)) return;
        if (!afterCommand && !reconciling.current && (startLock.current || decisionLock.current)) return;
        if(pendingMission.current && data.some(v=>v.mission.id===pendingMission.current))pendingMission.current=null;
        const applied = data.filter(v => v.mission.status === "APPLIED" && !confirmed.current.has(v.mission.id));
        if (applied.length > 0 && verifyMapping.current) {
          const warnings = await verifyMapping.current();
          if (Object.values(warnings).some(Boolean)) throw new Error("mapping_read");
          if (outdated()) return;
          applied.forEach(v => confirmed.current.add(v.mission.id));
        }
        if (cancelled) return;
        setViews(data);
        if(reconciling.current){
          reconciling.current=false;startLock.current=false;decisionLock.current=false;setStarting(false);setDeciding(false);
        }
        const attempt = submitted.current;
        const unresolved = attempt && data.some(v => v.mission.id === attempt.id && v.mission.revision === attempt.revision);
        if (unresolved) setError("La décision n’est pas confirmée. Relisez la proposition avant tout nouvel envoi.");
        else { submitted.current = null; setError(""); }
        setReady(true);
        if (startLock.current || data.some(missionOpen)) timer = window.setTimeout(() => void refresh(), 1000);
      } catch (failure) {
        if (!cancelled && !outdated()) {
          if (sharedMissions && failure instanceof MissionHttpError && failure.status === 404) setOutsideScope(true);
          setReady(false);
          setViews([]);
          setError("Suivi indisponible. Actualisez le suivi pour relire la mission.");
        }
      }
    }
    readAfterCommand.current = () => {
      window.clearTimeout(timer);
      return refresh(true);
    };
    void refresh();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [activeTenant, closingFolderId, account, sharedMissions, pendingMission, reload]);

  async function act(v?: MissionView, action?: MissionAction, targetCode?: string) {
    const lock = v ? decisionLock : startLock;
    if (lock.current) return;
    const reread = readAfterCommand.current;
    if (!reread) return;
    lock.current = true;
    const current = captureSessionGuard();
    const busy = v ? setDeciding : setStarting;
    busy(true);
    setError("");
    try {
      if (v && action) {
        submitted.current = { id: v.mission.id, revision: v.mission.revision };
        await decideMission(activeTenant, closingFolderId, account, v, action, targetCode);
      } else {
        const missionId=pendingMission.current??crypto.randomUUID();pendingMission.current=missionId;
        await startMission(activeTenant, closingFolderId, account, missionId);
      }
    } catch {
      if (mounted.current && current()) setError("La demande n’a pas été confirmée. Vérifiez le dernier état de la mission.");
    } finally {
      if (current() && (mounted.current || (v?.mission.decisionMode === "ASSIGNMENT" && (action === "ACCEPT" || action === "CORRECT")))) {
        reconciling.current = true;
        if (mounted.current) setReady(false);
        // The dossier still needs the committed decision if its account sheet was closed during POST.
        await reread();
      }
    }
  }
  if (outsideScope) return <AiMappingSuggestionsV1Panel {...props} />;
  const blocked = !missionWritable || !ready || starting || deciding;
  return <section className="grid gap-3 rounded-lg border p-4" aria-label={`Mission pour le compte ${account}`}>
    <h4 className="text-lg font-semibold">Préparer une proposition pour le compte {account}</h4>
    <Button type="button" disabled={blocked || views.some(missionOpen)} onClick={() => void act()}>Lancer la mission</Button>
    {error && <div role="status">{error} <Button type="button" onClick={() => { setError(""); setReload(n => n + 1); }}>Actualiser le suivi</Button></div>}
    {views.map(v => {
      const m = v.mission;
      const p = m.proposal;
      return <article key={m.id} aria-label={m.objective} className="grid min-w-0 gap-2 border-t pt-3">
        <strong aria-live="polite">{missionLabels[m.status]}</strong>
        {p && <p>Balance v{p.importVersion} · référentiel v{p.taxonomyVersion}</p>}
        {p && <MappingSuggestionsV2AccountCard inference item={{
          schemaVersion: "mapping-suggestion-v2", scope: "ACCOUNT", outcome: "SUGGESTION", accountCode: m.scope.accountCode,
          accountLabel: p.accountLabel, targetCode: p.targetCode, suggestionFingerprint: p.fingerprint, evidenceCodes: p.evidence,
          explanationCode: "TARGET_SUPPORTED_BY_CANDIDATE_EVIDENCE", requiresHumanReview: true
        }} selectableTargetByCode={new Map([[p.targetCode, { code: p.targetCode, label: p.targetLabel, selectable: true }]])} />}
        {m.receipt && <p>Décision enregistrée · {missionEventLabel(m.receipt.action)} · proposition {m.receipt.proposedTarget}
          {m.receipt.appliedTarget && <> · rubrique appliquée {m.receipt.appliedTarget}</>}</p>}
        {m.status === "ABSTAINED" && <p>{missionEventLabel(v.history[v.history.length - 1].action)}</p>}
        {m.status === "WAITING" && <div className="flex flex-wrap gap-2">
          {m.decisionMode === "ASSIGNMENT" ? <>
            <Button type="button" disabled={blocked} onClick={() => void act(v, "ACCEPT")}>Appliquer la proposition</Button>
            <label>Rubrique corrigée
              <select disabled={blocked} value={corrections[m.id] ?? ""} onChange={e => setCorrections({ ...corrections, [m.id]: e.target.value })}>
                <option value="">Choisir une autre rubrique</option>
                {selectableTargets.filter(t => t.selectable && !t.deprecated && t.code !== p?.targetCode)
                  .map(t => <option key={t.code} value={t.code}>{t.label} · {t.code}</option>)}
              </select>
            </label>
            <Button type="button" disabled={blocked || !corrections[m.id]} onClick={() => void act(v, "CORRECT", corrections[m.id])}>Corriger et appliquer</Button>
          </> : <Button type="button" disabled={blocked} onClick={() => void act(v, "AGREE")}>Enregistrer mon accord sans affecter le compte</Button>}
          <Button type="button" variant="outline" disabled={blocked} onClick={() => void act(v, "REJECT")}>Rejeter la proposition</Button>
        </div>}
        {missionOpen(v) && <Button type="button" variant="outline" disabled={blocked} onClick={() => void act(v, "CANCEL")}>Annuler la mission</Button>}
        <details><summary>Suivre la mission</summary>
          <p className="break-all">Mission {m.id} · {activeTenant.tenantName} · compte {m.scope.accountCode}</p>
          <p>{m.reads}/{m.maxReads} lectures · {m.attempts}/{m.maxAttempts} tentative réservée (simulateur local) · 0 USD externe</p>
          <p>Échéance de démonstration : {new Date(m.deadline).toLocaleString("fr-CH")}</p>
          {p && <p className="break-all">Proposition {p.id} · version {p.version}</p>}
          {m.receipt && <p className="break-all">Décision sur la révision {m.receipt.baseRevision}
            {m.receipt.mappingId && <> · Référence de l’affectation enregistrée {m.receipt.mappingId}</>}</p>}
          <ol>{v.history.map(e => <li key={e.revision} className="break-words">
            <time dateTime={e.at}>{new Date(e.at).toLocaleString("fr-CH")}</time> · {missionEventLabel(e.action)}
            {" · "}{e.actorId ? `Comptable ${e.actorId}` : "Ritomer"}
          </li>)}</ol>
        </details>
      </article>;
    })}
    {!views.some(v => v.mission.proposal) && <ManualMappingLink />}
  </section>;
}

function LocalInferencePanel({
  activeTenant, closingFolderId, selectableTargets = [], suggestionsRefreshRequestId = 0, onSuggestionsRefreshSettled
}: AiMappingSuggestionsPanelProps) {
  const requested = useRef(false);
  const [pending, setPending] = useState(false);
  const [response, setResponse] = useState<Awaited<ReturnType<typeof requestLocalMappingSuggestion>>>();
  const item = response === null ? null : response?.item;
  const provenance = response?.provenance;
  const acknowledge = useRef(onSuggestionsRefreshSettled);
  acknowledge.current = onSuggestionsRefreshSettled;
  useEffect(() => {
    if (suggestionsRefreshRequestId > 0) acknowledge.current?.(suggestionsRefreshRequestId, true);
  }, [suggestionsRefreshRequestId]);

  async function request() {
    if (requested.current) return;
    requested.current = true;
    setPending(true);
    setResponse(await requestLocalMappingSuggestion(closingFolderId, activeTenant));
    setPending(false);
  }

  const currentAccount = useContext(AssistanceAccount);
  if (currentAccount && currentAccount !== "1000") return <p>La demande locale disponible porte sur le compte 1000.</p>;
  const targets = new Map(selectableTargets.filter((target) => target.selectable).map((target) => [target.code, target]));
  return (
    <section className="grid gap-3 rounded-lg border p-4" aria-label="Suggestion pour le compte 1000" data-trial-id={provenance?.trialId}>
      <h4 className="text-lg font-semibold">Suggestion pour le compte 1000</h4>
      <p className="text-sm text-muted-foreground">Vous choisissez l’affectation.</p>
      {provenance && <p>{item?.outcome === "SUGGESTION" || item?.outcome === "ABSTENTION" ? "Source :" : "Tentative vers"} {inferenceSourceLabels[provenance.source]} · Essai {provenance.trialId}</p>}
      <Button type="button" disabled={pending || item !== undefined} onClick={() => void request()}>
        {pending ? "Demande en cours…" : "Demander une suggestion"}
      </Button>
      <div aria-live="polite">
        {item === undefined ? null : item === null ? <StateMessage text="Suggestion indisponible. L’affectation manuelle reste disponible." /> :
          item.outcome === "TECHNICAL_DEGRADATION" ? <StateMessage text={
            item.degradationCode === "TIMEOUT" ? "Délai dépassé. L’affectation manuelle reste disponible." :
            item.degradationCode === "INVALID_MODEL_OUTPUT" ? "Réponse invalide. L’affectation manuelle reste disponible." :
            "Suggestion indisponible. L’affectation manuelle reste disponible."
          } /> :
          item.outcome === "SUGGESTION" || item.outcome === "ABSTENTION" ?
            <MappingSuggestionsV2AccountCard item={item} selectableTargetByCode={targets} inference /> :
            <><StateMessage text={deriveMappingSuggestionV2UserMessage(item)} /><ManualMappingLink /></>}
      </div>
    </section>
  );
}

function AiMappingSuggestionsV1Panel({
  activeTenant,
  closingFolderId,
  selectableTargets = [],
  suggestionsRefreshRequestId = 0,
  onManualMappingMutationConfirmed,
  onSuggestionsRefreshSettled
}: AiMappingSuggestionsPanelProps) {
  const [state, setState] = useState<MappingSuggestionsShellState>({ kind: "loading" });
  const [correctTargetByAccount, setCorrectTargetByAccount] = useState<Record<string, string>>({});
  const [reviewCommentByAccount, setReviewCommentByAccount] = useState<Record<string, string>>({});
  const [decisionStateByAccount, setDecisionStateByAccount] = useState<Record<string, DecisionReviewState|undefined>>(()=>Object.fromEntries(Array.from(folderOperations(activeTenant,closingFolderId).decisions,([code,a])=>[code,{kind:"network_error",decision:a.request.decision}])));
  const decisionAttemptByAccountRef = useRef<Record<string, DecisionAttempt | undefined>>({});
  const inFlightAccountsRef = useRef<Set<string>>(new Set());
  const hasLoadedSuggestionsRef = useRef(false);
  const outstanding=folderOperations(activeTenant,closingFolderId).decisions;
  const unresolved=useRef(new Set(outstanding.keys()));
  const [readingResult,setReadingResult]=useState(false);
  const [receiptMessage,setReceiptMessage]=useState("");
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  async function reconcileDecision(code:string,retry=false) {
    const attempt=outstanding.get(code), current=captureSessionGuard();
    if(!attempt || readingResult || (retry && !attempt.retry))return;
    attempt.retry=false;setReadingResult(true);setReceiptMessage("");
    const result=retry?await recordMappingSuggestionDecision(closingFolderId,code,activeTenant,attempt.key,attempt.request):null;
    const receipt=retry?(result?.kind==="success" || result?.kind==="conflict"?result.result:null):await readDecisionReceipt(closingFolderId,code,activeTenant,attempt.key,attempt.request.decision);
    if(!alive.current || !current() || outstanding.get(code)!==attempt)return;
    if(receipt==="absent"){attempt.retry=true;setReceiptMessage("Aucun reçu terminal disponible. Vous pouvez reprendre la même demande.");}
    else if(!receipt){setReceiptMessage("Résultat indisponible. La commande reste en attente de relecture.");}
    else{
      outstanding.delete(code);unresolved.current.delete(code);delete decisionAttemptByAccountRef.current[code];
      const refreshed=await refreshSuggestionsAfterDecision();
      const warnings=isManualMappingMutationResult(receipt)?await onManualMappingMutationConfirmed?.():{};
      if(!alive.current || !current())return;
      setDecisionStateByAccount(states=>({...states,[code]:receipt.resultKind.startsWith("CONFLICT_")?{kind:"conflict",result:receipt,decision:attempt.request.decision}:{kind:"success",result:receipt,refreshSuggestionsFailed:!refreshed,manualMappingRefreshWarnings:warnings??{}}}));
      setReceiptMessage("Reçu relu pour le compte "+code+".");
    }
    setReadingResult(false);
  }

  useEffect(() => {
    let cancelled = false;

    async function loadSuggestions() {
      const isInitialLoad = !hasLoadedSuggestionsRef.current;

      if (isInitialLoad) {
        setState({ kind: "loading" });
      }

      const nextState = await loadMappingSuggestionsShellState(closingFolderId, activeTenant);

      if (cancelled) {
        return;
      }

      if (isInitialLoad || nextState.kind === "ready") {
        setState(nextState);
      }

      hasLoadedSuggestionsRef.current = true;

      if (!isInitialLoad && suggestionsRefreshRequestId > 0) {
        onSuggestionsRefreshSettled?.(suggestionsRefreshRequestId, nextState.kind === "ready");
      }
    }

    void loadSuggestions();

    return () => {
      cancelled = true;
    };
  }, [activeTenant, closingFolderId, onSuggestionsRefreshSettled, suggestionsRefreshRequestId]);

  async function refreshSuggestionsAfterDecision() {
    const nextState = await loadMappingSuggestionsShellState(closingFolderId, activeTenant);

    if (nextState.kind !== "ready") {
      return false;
    }

    setState(nextState);
    return true;
  }

  function resetDecisionAttempt(accountCode: string) {
    if(unresolved.current.has(accountCode))return;
    delete decisionAttemptByAccountRef.current[accountCode];
    setDecisionStateByAccount((current) => ({
      ...current,
      [accountCode]: { kind: "idle" }
    }));
  }

  function handleCorrectTargetChange(accountCode: string, targetCode: string) {
    setCorrectTargetByAccount((current) => ({
      ...current,
      [accountCode]: targetCode
    }));
    resetDecisionAttempt(accountCode);
  }

  function handleReviewCommentChange(accountCode: string, reviewComment: string) {
    setReviewCommentByAccount((current) => ({
      ...current,
      [accountCode]: reviewComment
    }));
    resetDecisionAttempt(accountCode);
  }

  async function handleDecision(
    readModel: MappingSuggestionsReadModel,
    suggestion: MappingSuggestion,
    decision: MappingSuggestionDecision
  ) {
    if (outstanding.has(suggestion.accountCode) || inFlightAccountsRef.current.has(suggestion.accountCode)) {
      return;
    }

    const decisionRequest = buildDecisionRequest(
      readModel,
      suggestion,
      decision,
      correctTargetByAccount[suggestion.accountCode] ?? "",
      reviewCommentByAccount[suggestion.accountCode] ?? "",
      selectableTargets
    );

    if (decisionRequest === null) {
      setDecisionStateByAccount((current) => ({
        ...current,
        [suggestion.accountCode]: {
          kind: "bad_request",
          decision
        }
      }));
      delete decisionAttemptByAccountRef.current[suggestion.accountCode];
      return;
    }

    const canonicalPayload = createCanonicalDecisionPayload(suggestion.accountCode, decisionRequest);
    const previousAttempt = decisionAttemptByAccountRef.current[suggestion.accountCode];
    const idempotencyKey =
      previousAttempt?.canonicalPayload === canonicalPayload
        ? previousAttempt.idempotencyKey
        : generateMappingSuggestionDecisionIdempotencyKey();

    decisionAttemptByAccountRef.current[suggestion.accountCode] = {
      canonicalPayload,
      idempotencyKey
    };
    const attempt:StoredDecision={key:idempotencyKey,request:decisionRequest,retry:false};
    const sameSession=captureSessionGuard();
    outstanding.set(suggestion.accountCode,attempt);
    inFlightAccountsRef.current.add(suggestion.accountCode);
    setDecisionStateByAccount((current) => ({
      ...current,
      [suggestion.accountCode]: {
        kind: "submitting",
        decision
      }
    }));

    const result = await recordMappingSuggestionDecision(
      closingFolderId,
      suggestion.accountCode,
      activeTenant,
      idempotencyKey,
      decisionRequest
    );

    inFlightAccountsRef.current.delete(suggestion.accountCode);
    if(!alive.current || !sameSession() || outstanding.get(suggestion.accountCode)!==attempt)return;

    if (result.kind === "success") {
      outstanding.delete(suggestion.accountCode);
      delete decisionAttemptByAccountRef.current[suggestion.accountCode];
      const refreshSuggestionsSucceeded = await refreshSuggestionsAfterDecision();
      let manualMappingRefreshWarnings: ManualMappingRefreshWarnings = {};

      if (isManualMappingMutationResult(result.result)) {
        try {
          manualMappingRefreshWarnings = (await onManualMappingMutationConfirmed?.()) ?? {};
        } catch {
          manualMappingRefreshWarnings = { mappingFailed: true };
        }
      }

      setDecisionStateByAccount((current) => ({
        ...current,
        [suggestion.accountCode]: {
          kind: "success",
          result: result.result,
          refreshSuggestionsFailed: !refreshSuggestionsSucceeded,
          manualMappingRefreshWarnings
        }
      }));
      return;
    }

    if (shouldReuseDecisionAttemptForRetry(result) || result.kind==="invalid_payload" || result.kind==="unexpected"){unresolved.current.add(suggestion.accountCode);}
    else {
      outstanding.delete(suggestion.accountCode);delete decisionAttemptByAccountRef.current[suggestion.accountCode];
    }

    setDecisionStateByAccount((current) => ({
      ...current,
      [suggestion.accountCode]: {
        ...result,
        decision
      }
    }));
  }

  return (
    <section aria-labelledby="ai-mapping-suggestion-title" className="rounded-lg border bg-muted/20 p-4">
      <div className="grid gap-4">
        {Array.from(outstanding).map(([code,attempt])=><div key={code}>Compte {code} · décision à vérifier <button type="button" disabled={readingResult || inFlightAccountsRef.current.has(code)} onClick={()=>void reconcileDecision(code)}>Relire le résultat de la décision</button>{attempt.retry && <button type="button" disabled={readingResult} onClick={()=>void reconcileDecision(code,true)}>Reprendre la même demande</button>}</div>)}
        {receiptMessage && <p role="status">{receiptMessage}</p>}
        <div className="grid gap-2">
          <p className="label-eyebrow">Aide locale a la revue</p>
          <h4
            className="text-lg font-semibold text-foreground"
            id="ai-mapping-suggestion-title"
          >
            Suggestions de mapping a revoir
          </h4>
          <p className="text-sm text-muted-foreground">
            Aucune IA reelle n'est active. Aucun service IA externe n'est appele. Le mapping manuel reste la reference.
          </p>
          <p className="text-sm font-medium text-foreground">
            Revue humaine obligatoire. Aucune decision automatique.
          </p>
        </div>

        <MappingSuggestionsStateSlot
          decisionStateByAccount={decisionStateByAccount}
          correctTargetByAccount={correctTargetByAccount}
          reviewCommentByAccount={reviewCommentByAccount}
          selectableTargets={selectableTargets}
          state={state}
          onCorrectTargetChange={handleCorrectTargetChange}
          onDecision={handleDecision}
          onReviewCommentChange={handleReviewCommentChange}
        />
      </div>
    </section>
  );
}

function AiMappingSuggestionsV2Panel({
  activeTenant,
  closingFolderId,
  selectableTargets = [],
  suggestionsRefreshRequestId = 0,
  onSuggestionsRefreshSettled
}: AiMappingSuggestionsPanelProps) {
  const [state, setState] = useState<MappingSuggestionsV2ShellState>({ kind: "loading" });
  const hasLoadedSuggestionsRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function loadSuggestions() {
      const isInitialLoad = !hasLoadedSuggestionsRef.current;

      if (isInitialLoad) {
        setState({ kind: "loading" });
      }

      const nextState = await loadMappingSuggestionsV2ShellState(closingFolderId, activeTenant);

      if (cancelled) {
        return;
      }

      setState(nextState);
      hasLoadedSuggestionsRef.current = true;

      if (!isInitialLoad && suggestionsRefreshRequestId > 0) {
        onSuggestionsRefreshSettled?.(suggestionsRefreshRequestId, nextState.kind === "ready");
      }
    }

    void loadSuggestions();

    return () => {
      cancelled = true;
    };
  }, [activeTenant, closingFolderId, onSuggestionsRefreshSettled, suggestionsRefreshRequestId]);

  return (
    <section aria-labelledby="ai-mapping-suggestion-title" className="rounded-lg border bg-muted/20 p-4">
      <div className="grid gap-4">
        <div className="grid gap-2">
          <p className="label-eyebrow">Aide locale a la revue</p>
          <h4
            className="text-lg font-semibold text-foreground"
            id="ai-mapping-suggestion-title"
          >
            Suggestions de mapping a revoir
          </h4>
          <div className="rounded-lg border bg-background/80 p-3 text-sm font-semibold text-foreground">
            {mappingSuggestionsV2SimulationBanner}
          </div>
          <p className="text-sm text-muted-foreground">
            Simulation locale non autoritative. Pas un jeu de reference valide; le mapping manuel
            reste l'autorite metier.
          </p>
        </div>

        <MappingSuggestionsV2StateSlot
          selectableTargets={selectableTargets}
          state={state}
        />
      </div>
    </section>
  );
}

function MappingSuggestionsV2StateSlot({
  state,
  selectableTargets
}: {
  state: MappingSuggestionsV2ShellState;
  selectableTargets: AiMappingSuggestionReviewTarget[];
}) {
  if (state.kind === "loading") {
    return <StateMessage text="Chargement de la simulation locale." />;
  }

  if (state.kind === "unavailable") {
    return (
      <div className="grid gap-3">
        <StateMessage text={mappingSuggestionsV2UnavailableMessage} />
        <ManualMappingLink />
      </div>
    );
  }

  return (
    <MappingSuggestionsV2ReadModelView
      readModel={state.readModel}
      selectableTargets={selectableTargets}
    />
  );
}

function MappingSuggestionsV2ReadModelView({
  readModel,
  selectableTargets
}: {
  readModel: MappingSuggestionsV2ReadModel;
  selectableTargets: AiMappingSuggestionReviewTarget[];
}) {
  const selectableTargetByCode = new Map(
    selectableTargets
      .filter((target) => target.selectable)
      .map((target) => [target.code, target])
  );
  const globalItems = readModel.items.filter(isMappingSuggestionV2GlobalItem);
  const selectedAccount = useContext(AssistanceAccount);
  const accountItems = readModel.items.filter(isMappingSuggestionV2AccountItem).filter(i=>!selectedAccount || i.accountCode===selectedAccount);
  const outcomeCounts = countMappingSuggestionV2Outcomes(readModel.items);

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 rounded-lg border bg-background/80 p-4">
        <dl className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <MetricItem label="resultats locaux" value={formatLocalResultCount(readModel.items.length)} />
          <MetricItem
            label="import courant"
            value={readModel.latestImportVersion === undefined ? "aucun" : String(readModel.latestImportVersion)}
          />
          <MetricItem label="autorite metier" value="mapping manuel" />
          <MetricItem label="decisions" value="aucune action ici" />
        </dl>
        <div aria-label="résumé local de la simulation" className="grid gap-3">
          <div className="grid gap-1">
            <p className="text-sm font-semibold text-foreground">Résumé local de la simulation</p>
            <p className="text-sm text-muted-foreground">
              Comptage local des statuts de simulation. Il ne certifie rien et ne remplace pas
              l'affectation manuelle.
            </p>
          </div>
          <dl className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            {mappingSuggestionV2OutcomeOrder.map((outcome) => (
              <MetricItem
                key={outcome}
                label={mappingSuggestionV2OutcomeSummaryLabels[outcome]}
                value={String(outcomeCounts[outcome])}
              />
            ))}
          </dl>
        </div>
      </div>

      {globalItems.length > 0 ? (
        <ul className="grid gap-3">
          {globalItems.map((item, index) => (
            <li key={`${item.outcome}-${item.scope}-${index}`}>
              <MappingSuggestionsV2GlobalMessage item={item} />
            </li>
          ))}
        </ul>
      ) : null}

      {accountItems.length === 0 && globalItems.length === 0 ? (
        <div className="grid gap-3 rounded-lg border bg-background/80 p-4">
          <p className="text-sm font-semibold text-foreground">Aucun resultat local</p>
          <p className="text-sm text-muted-foreground">
            Le mapping manuel reste disponible pour affecter les comptes.
          </p>
          <ManualMappingLink />
        </div>
      ) : null}

      {accountItems.length > 0 ? (
        <ul className="grid gap-4">
          {accountItems.map((item) => (
            <li key={`${item.outcome}-${item.accountCode}`}>
              <MappingSuggestionsV2AccountCard
                item={item}
                selectableTargetByCode={selectableTargetByCode}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function MappingSuggestionsV2GlobalMessage({
  item
}: {
  item: Extract<MappingSuggestionV2, { scope: "REQUEST" | "BATCH" }>;
}) {
  return (
    <article className="grid gap-3 rounded-lg border bg-background/80 p-4">
      <div className="grid gap-2">
        <p className="text-sm font-semibold text-foreground">
          {mappingSuggestionV2OutcomeDetailLabels[item.outcome]}
        </p>
        <dl className="grid min-w-0 gap-3 md:grid-cols-2">
          <DetailItem
            label="résultat local"
            value={mappingSuggestionV2OutcomeDetailLabels[item.outcome]}
          />
          <DetailItem
            label="interpretation"
            value={formatMappingSuggestionV2OutcomeExplanation(item.outcome)}
          />
        </dl>
        <p className="text-sm text-muted-foreground">
          {formatMappingSuggestionV2GlobalMessage(item)}
        </p>
      </div>
      <ManualMappingLink />
    </article>
  );
}

function MappingSuggestionsV2AccountCard({
  item,
  selectableTargetByCode, inference = false
}: {
  inference?: boolean;
  item: Extract<MappingSuggestionV2, { scope: "ACCOUNT" }>;
  selectableTargetByCode: Map<string, AiMappingSuggestionReviewTarget>;
}) {
  if (item.outcome === "SUGGESTION") {
    const target = selectableTargetByCode.get(item.targetCode);

    if (target === undefined) {
      return (
        <MappingSuggestionsV2AccountIssueCard
          accountCode={item.accountCode}
          accountLabel={item.accountLabel}
          message="Rubrique cible indisponible localement. L’affectation manuelle reste disponible."
          outcome={item.outcome}
          inference={inference}
          title={inference ? "Suggestion indisponible" : "Simulation locale indisponible"}
        />
      );
    }

    return (
      <article
        aria-label={`${inference ? "Résultat" : "simulation locale"} compte ${item.accountCode}`}
        className="grid min-w-0 gap-4 overflow-hidden rounded-lg border bg-background/80 p-4"
      >
        <div className="grid gap-3">
          <p className="text-sm font-semibold text-foreground">Proposition à vérifier</p>
          <dl className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <DetailItem label="compte" value={`${item.accountCode} - ${item.accountLabel}`} />
            <DetailItem label="rubrique cible" value={target.label} />
            <DetailItem
              label="interpretation"
              value={inference ? "Vérifiez la rubrique avant de choisir votre affectation." : formatMappingSuggestionV2OutcomeExplanation(item.outcome)}
            />
          </dl>
        </div>
        <MappingSuggestionsV2EvidenceList account={item.accountCode+" · "+item.accountLabel} target={target.code+" · "+target.label} evidenceCodes={item.evidenceCodes} />
        <ManualMappingLink />
      </article>
    );
  }

  if (item.outcome === "ABSTENTION") {
    return (
      <article
        aria-label={`${inference ? "Résultat" : "simulation locale"} compte ${item.accountCode}`}
        className="grid min-w-0 gap-4 overflow-hidden rounded-lg border bg-background/80 p-4"
      >
        <div className="grid gap-3">
          <p className="text-sm font-semibold text-foreground">Aucune proposition</p>
          <dl className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
            <DetailItem
              label={inference ? "résultat" : "résultat local"}
              value={mappingSuggestionV2OutcomeDetailLabels[item.outcome]}
            />
            <DetailItem label="compte" value={`${item.accountCode} - ${item.accountLabel}`} />
            <DetailItem
              label="motif metier"
              value={formatMappingSuggestionV2AbstentionReason(item.abstentionReasonCode)}
            />
          </dl>
        </div>
        <MappingSuggestionsV2EvidenceList account={item.accountCode+" · "+item.accountLabel} evidenceCodes={item.evidenceCodes} />
        <ManualMappingLink />
      </article>
    );
  }

  if (item.outcome === "PRECONDITION_BLOCK") {
    return (
      <MappingSuggestionsV2AccountIssueCard
        accountCode={item.accountCode}
        accountLabel={item.accountLabel}
        message={formatMappingSuggestionV2AccountPrecondition(item.preconditionBlockCode)}
        outcome={item.outcome}
        title="Affectation manuelle à utiliser"
      />
    );
  }

  return (
    <MappingSuggestionsV2AccountIssueCard
      accountCode={item.accountCode}
      accountLabel={item.accountLabel}
      message={mappingSuggestionsV2UnavailableMessage}
      outcome={item.outcome}
      title="Simulation locale indisponible"
    />
  );
}

function MappingSuggestionsV2AccountIssueCard({
  accountCode,
  accountLabel,
  message,
  outcome,
  title,
  inference = false
}: {
  inference?: boolean;
  accountCode: string;
  accountLabel: string;
  message: string;
  outcome: MappingSuggestionV2Outcome;
  title: string;
}) {
  return (
    <article
      aria-label={`${inference ? "Résultat" : "simulation locale"} compte ${accountCode}`}
      className="grid min-w-0 gap-4 overflow-hidden rounded-lg border bg-background/80 p-4"
    >
      <div className="grid gap-3">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <dl className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
          <DetailItem
            label={inference ? "résultat" : "résultat local"}
            value={mappingSuggestionV2OutcomeDetailLabels[outcome]}
          />
          <DetailItem label="compte" value={`${accountCode} - ${accountLabel}`} />
          <DetailItem label="suite possible" value={message} />
        </dl>
      </div>
      <ManualMappingLink />
    </article>
  );
}

function MappingSuggestionsV2EvidenceList({
  evidenceCodes,account,target
}: {
  account:string;target?:string;evidenceCodes: MappingSuggestionV2EvidenceCode[];
}) {
  return (
    <div className="grid gap-3">
      <h5 className="text-sm font-semibold text-foreground">Preuves metier</h5>
      <ul className="grid gap-3">
        {evidenceCodes.map((evidenceCode) => (
          <li
            className="rounded-lg border bg-muted/20 p-4 text-sm font-medium text-foreground"
            key={evidenceCode}
          >
            <details><summary>{formatMappingSuggestionV2Evidence(evidenceCode)}</summary><p>{evidenceCode==="ACCOUNT_LABEL"?account:target??"Référence détaillée indisponible."}</p></details>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ManualMappingLink() {
  return (
    <a className="text-sm font-semibold text-primary underline-offset-4 hover:underline" href={manualMappingTableHref}>
      Affecter manuellement
    </a>
  );
}

function isMappingSuggestionV2GlobalItem(
  item: MappingSuggestionV2
): item is Extract<MappingSuggestionV2, { scope: "REQUEST" | "BATCH" }> {
  return item.scope !== "ACCOUNT";
}

function isMappingSuggestionV2AccountItem(
  item: MappingSuggestionV2
): item is Extract<MappingSuggestionV2, { scope: "ACCOUNT" }> {
  return item.scope === "ACCOUNT";
}

function MappingSuggestionsStateSlot({
  state,
  selectableTargets,
  correctTargetByAccount,
  reviewCommentByAccount,
  decisionStateByAccount,
  onCorrectTargetChange,
  onReviewCommentChange,
  onDecision
}: {
  state: MappingSuggestionsShellState;
  selectableTargets: AiMappingSuggestionReviewTarget[];
  correctTargetByAccount: Record<string, string>;
  reviewCommentByAccount: Record<string, string>;
  decisionStateByAccount: Record<string, DecisionReviewState | undefined>;
  onCorrectTargetChange: (accountCode: string, targetCode: string) => void;
  onReviewCommentChange: (accountCode: string, reviewComment: string) => void;
  onDecision: (
    readModel: MappingSuggestionsReadModel,
    suggestion: MappingSuggestion,
    decision: MappingSuggestionDecision
  ) => void;
}) {
  if (state.kind === "loading") {
    return <StateMessage text="Chargement des suggestions de mapping." />;
  }

  if (state.kind !== "ready") {
    return <StateMessage text={formatShellState(state)} />;
  }

  return (
    <ReadModelView
      correctTargetByAccount={correctTargetByAccount}
      decisionStateByAccount={decisionStateByAccount}
      readModel={state.readModel}
      reviewCommentByAccount={reviewCommentByAccount}
      selectableTargets={selectableTargets}
      onCorrectTargetChange={onCorrectTargetChange}
      onDecision={onDecision}
      onReviewCommentChange={onReviewCommentChange}
    />
  );
}

function ReadModelView({
  readModel,
  selectableTargets,
  correctTargetByAccount,
  reviewCommentByAccount,
  decisionStateByAccount,
  onCorrectTargetChange,
  onReviewCommentChange,
  onDecision
}: {
  readModel: MappingSuggestionsReadModel;
  selectableTargets: AiMappingSuggestionReviewTarget[];
  correctTargetByAccount: Record<string, string>;
  reviewCommentByAccount: Record<string, string>;
  decisionStateByAccount: Record<string, DecisionReviewState | undefined>;
  onCorrectTargetChange: (accountCode: string, targetCode: string) => void;
  onReviewCommentChange: (accountCode: string, reviewComment: string) => void;
  onDecision: (
    readModel: MappingSuggestionsReadModel,
    suggestion: MappingSuggestion,
    decision: MappingSuggestionDecision
  ) => void;
}) {
  const selectedAccount = useContext(AssistanceAccount);
  const visibleSuggestions = readModel.suggestions.filter(s => !selectedAccount || s.accountCode === selectedAccount);
  const suggestionsCount = visibleSuggestions.length;

  return (
    <div className="grid gap-4">
      <div className="rounded-lg border bg-background/80 p-4">
        <dl className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <MetricItem label="suggestions a revoir" value={formatSuggestionCount(suggestionsCount)} />
          <MetricItem
            label="import courant"
            value={readModel.latestImportVersion === null ? "aucune" : String(readModel.latestImportVersion)}
          />
          <MetricItem label="autorite metier" value="mapping manuel" />
          <MetricItem label="revue humaine" value="obligatoire" />
        </dl>
      </div>

      <StateMessage text={stateLabels[readModel.state]} />

      <MappingSuggestionErrors errors={readModel.errors} />

      {visibleSuggestions.length === 0 ? (
        <div className="grid gap-2 rounded-lg border bg-background/80 p-4">
          <p className="text-sm font-semibold text-foreground">Aucune suggestion a revoir</p>
          <p className="text-sm text-muted-foreground">
            Aucune suggestion n'est generee. Le mapping manuel reste disponible et fait reference pour cette demo.
          </p>
        </div>
      ) : (
        <ul className="grid gap-4">
          {visibleSuggestions.map((suggestion) => (
            <li key={suggestion.accountCode}>
              <SuggestionCard
                correctTargetCode={correctTargetByAccount[suggestion.accountCode] ?? ""}
                decisionState={decisionStateByAccount[suggestion.accountCode] ?? { kind: "idle" }}
                readModel={readModel}
                reviewComment={reviewCommentByAccount[suggestion.accountCode] ?? ""}
                selectableTargets={selectableTargets}
                suggestion={suggestion}
                onCorrectTargetChange={onCorrectTargetChange}
                onDecision={onDecision}
                onReviewCommentChange={onReviewCommentChange}
              />
            </li>
          ))}
        </ul>
      )}

      <RetainedDecisionStatuses
        decisionStateByAccount={selectedAccount ? {[selectedAccount]:decisionStateByAccount[selectedAccount]} : decisionStateByAccount}
        visibleAccountCodes={new Set(readModel.suggestions.map((suggestion) => suggestion.accountCode))}
      />
    </div>
  );
}

function SuggestionCard({
  readModel,
  suggestion,
  selectableTargets,
  correctTargetCode,
  reviewComment,
  decisionState,
  onCorrectTargetChange,
  onReviewCommentChange,
  onDecision
}: {
  readModel: MappingSuggestionsReadModel;
  suggestion: MappingSuggestion;
  selectableTargets: AiMappingSuggestionReviewTarget[];
  correctTargetCode: string;
  reviewComment: string;
  decisionState: DecisionReviewState;
  onCorrectTargetChange: (accountCode: string, targetCode: string) => void;
  onReviewCommentChange: (accountCode: string, reviewComment: string) => void;
  onDecision: (
    readModel: MappingSuggestionsReadModel,
    suggestion: MappingSuggestion,
    decision: MappingSuggestionDecision
  ) => void;
}) {
  const selectableTargetOptions = selectableTargets.filter((target) => target.selectable);
  const selectableTargetCodes = new Set(selectableTargetOptions.map((target) => target.code));
  const decisionable =
    (readModel.state === "READY" || readModel.state === "PARTIAL") &&
    readModel.latestImportVersion !== null;
  const submitting = ["submitting","server_error","network_error","timeout","invalid_payload","unexpected"].includes(decisionState.kind);
  const normalizedReviewComment = reviewComment.trim();
  const reviewCommentOverLimit = normalizedReviewComment.length > 600;
  const correctTargetSelectable = selectableTargetCodes.has(correctTargetCode);
  const correctTargetDifferent = correctTargetCode !== suggestion.suggestedTargetCode;
  const correctDisabled =
    !decisionable ||
    submitting ||
    reviewCommentOverLimit ||
    correctTargetCode === "" ||
    !correctTargetSelectable ||
    !correctTargetDifferent;
  const primaryDecisionDisabled = !decisionable || submitting || reviewCommentOverLimit;

  return (
    <article
      aria-label={`suggestion mapping ${suggestion.accountCode} a revoir`}
      className="grid min-w-0 gap-4 overflow-hidden rounded-lg border bg-background/80 p-4"
    >
      <div className="grid gap-3">
        <dl className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
          <DetailItem label="compte" value={suggestion.accountCode} />
          <DetailItem label="libelle compte" value={suggestion.accountLabel} />
          <DetailItem label="cible suggeree" value={suggestion.suggestedTargetCode} />
          <DetailItem label="confiance" value={formatConfidence(suggestion.confidence)+" · valeur du simulateur"} />
          <DetailItem
            label="revue humaine"
            value={suggestion.requiresHumanReview ? "obligatoire" : "indisponible"}
          />
        </dl>

        <div className="rounded-lg border bg-muted/20 p-4">
          <p className="text-sm text-muted-foreground">Raison de suggestion</p>
          <p className="mt-2 text-sm font-medium text-foreground">
            {suggestion.rationale}
          </p>
        </div>
      </div>

      <div className="grid gap-3">
        <details><summary>Provenance et versions</summary><p>Suggestion locale · {suggestion.accountCode} · balance v{readModel.latestImportVersion ?? "indisponible"}</p>
          {([["Consigne",suggestion.promptVersion],["Modèle",suggestion.modelVersion]] as const).map(([label,value])=>
            <p key={label}>{label} · {/stub|contract.only|not.applicable/i.test(value) ? "Simulation locale" : value}</p>)}</details>
        <h5 className="text-sm font-semibold text-foreground">Preuves</h5>
        <ul className="grid gap-3">
          {suggestion.evidence.map((evidence, index) => (
            <li
              className="rounded-lg border bg-muted/20 p-4 text-sm text-foreground"
              key={`${suggestion.accountCode}-${evidence.type}-${evidence.ref}-${index}`}
            >
              <details><summary>Consulter la source · {formatEvidenceType(evidence.type)}</summary>
              <p>Compte {suggestion.accountCode} · balance v{readModel.latestImportVersion} · référentiel v{readModel.taxonomyVersion}</p>
              <dl className="grid gap-2">
                <DetailItem label="source" value={formatEvidenceType(evidence.type)} />
                <DetailItem label="repere" value={formatEvidenceReference(evidence)} />
                <DetailItem label="extrait" value={evidence.snippet} />
              </dl>{(evidence.type==="RULE_DOC" || evidence.type==="NOTE_TEMPLATE") && <p>La référence fournit cet extrait. Aucun original consultable n’est joint à la suggestion.</p>}</details>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid gap-4 rounded-lg border bg-muted/20 p-4">
        <div className="grid gap-2">
          <h5 className="text-sm font-semibold text-foreground">Decision humaine</h5>
          <p className="text-sm text-muted-foreground">
            Revue humaine obligatoire. Le mapping manuel reste la reference.
          </p>
        </div>

        <div className="grid gap-2">
          <label
            className="text-sm font-medium text-foreground"
            htmlFor={`ai-review-comment-${suggestion.accountCode}`}
          >
            Commentaire de revue
          </label>
          <textarea
            className="min-h-20 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-muted"
            disabled={submitting}
            id={`ai-review-comment-${suggestion.accountCode}`}
            maxLength={600}
            onChange={(event) => {
              onReviewCommentChange(suggestion.accountCode, event.currentTarget.value);
            }}
            value={reviewComment}
          />
          <p className="text-sm text-muted-foreground">
            {normalizedReviewComment.length}/600
          </p>
          {reviewCommentOverLimit ? (
            <p className="text-sm font-medium text-[hsl(var(--error-default))]">
              Commentaire de revue limite a 600 caracteres.
            </p>
          ) : null}
        </div>

        <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(8rem,auto)_minmax(11rem,auto)_minmax(8rem,auto)] xl:items-end">
          <div className="grid min-w-0 gap-2">
            <label
              className="text-sm font-medium text-foreground"
              htmlFor={`ai-correction-target-${suggestion.accountCode}`}
            >
              Corriger avec une autre cible
            </label>
            <select
              className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground disabled:cursor-not-allowed disabled:bg-muted"
              disabled={!decisionable || submitting}
              id={`ai-correction-target-${suggestion.accountCode}`}
              onChange={(event) => {
                onCorrectTargetChange(suggestion.accountCode, event.currentTarget.value);
              }}
              value={correctTargetCode}
            >
              <option value="">Corriger avec une autre cible</option>
              {selectableTargetOptions.map((target) => (
                <option key={target.code} value={target.code}>
                  {formatTargetOption(target)}
                </option>
              ))}
            </select>
            {correctTargetCode === suggestion.suggestedTargetCode ? (
              <p className="text-sm font-medium text-foreground">
                La cible corrigee doit differer de la cible suggeree.
              </p>
            ) : null}
          </div>

          <Button
            className="w-full xl:w-auto"
            disabled={primaryDecisionDisabled}
            onClick={() => {
              onDecision(readModel, suggestion, "ACCEPT");
            }}
            type="button"
          >
            Appliquer la proposition
          </Button>

          <Button
            className="w-full xl:w-auto"
            disabled={correctDisabled}
            onClick={() => {
              onDecision(readModel, suggestion, "CORRECT");
            }}
            type="button"
            variant="outline"
          >
            Appliquer la cible corrigée
          </Button>

          <Button
            className="w-full xl:w-auto"
            disabled={primaryDecisionDisabled}
            onClick={() => {
              onDecision(readModel, suggestion, "REJECT");
            }}
            type="button"
            variant="outline"
          >
            Rejeter la proposition
          </Button>
        </div>

        {!decisionable ? (
          <p className="text-sm font-medium text-foreground">Revue humaine obligatoire.</p>
        ) : null}

        <DecisionStatus state={decisionState} />
      </div>
    </article>
  );
}

function MappingSuggestionErrors({ errors }: { errors: MappingSuggestionError[] }) {
  if (errors.length === 0) {
    return null;
  }

  return (
    <div className="grid gap-3">
      <h5 className="text-sm font-semibold text-foreground">Points de revue</h5>
      <ul className="grid gap-3">
        {errors.map((error, index) => (
          <li
            className="rounded-lg border bg-background/80 p-4 text-sm font-medium text-foreground"
            key={`${error.code}-${index}`}
          >
            {formatMappingSuggestionError(error)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function formatMappingSuggestionV2GlobalMessage(
  item: Extract<MappingSuggestionV2, { scope: "REQUEST" | "BATCH" }>
) {
  if (item.outcome === "POLICY_BLOCK") {
    return "Cette demande n'est pas eligible a l'affectation assistee locale. L'affectation manuelle reste disponible.";
  }

  if (item.outcome === "PRECONDITION_BLOCK") {
    return "La balance courante doit etre verifiee avant la simulation locale. L'affectation manuelle reste disponible.";
  }

  return mappingSuggestionsV2UnavailableMessage;
}

function formatMappingSuggestionV2AbstentionReason(
  reasonCode: Extract<MappingSuggestionV2, { outcome: "ABSTENTION" }>["abstentionReasonCode"]
) {
  if (reasonCode === "OUT_OF_SCOPE") {
    return "Ce compte est hors perimetre de l'affectation assistee locale.";
  }

  if (reasonCode === "CONFLICTING_SIGNALS") {
    return "Les elements disponibles pointent vers plusieurs traitements incompatibles.";
  }

  if (reasonCode === "INSUFFICIENT_EVIDENCE") {
    return "Les preuves disponibles ne suffisent pas pour proposer une rubrique.";
  }

  if (reasonCode === "TAXONOMY_GAP") {
    return "Aucune rubrique selectionnable locale ne couvre clairement ce concept.";
  }

  return "Plusieurs rubriques selectionnables restent plausibles.";
}

function formatMappingSuggestionV2AccountPrecondition(
  preconditionCode: Extract<
    MappingSuggestionV2,
    { outcome: "PRECONDITION_BLOCK"; scope: "ACCOUNT" }
  >["preconditionBlockCode"]
) {
  if (preconditionCode === "ACCOUNT_ALREADY_AFFECTED") {
    return "Compte deja affecte manuellement. La simulation ne decide rien; l'affectation manuelle reste l'action metier.";
  }

  if (preconditionCode === "ACCOUNT_NOT_IN_LATEST_IMPORT") {
    return "Compte absent du dernier import. La simulation ne decide rien; l'affectation manuelle reste disponible.";
  }

  return "Compte non eligible a la simulation locale. La simulation ne decide rien; l'affectation manuelle reste disponible.";
}

function formatMappingSuggestionV2Evidence(evidenceCode: MappingSuggestionV2EvidenceCode) {
  if (evidenceCode === "ACCOUNT_LABEL") {
    return "Libelle du compte verifie localement.";
  }

  return "Rubrique cible presente dans les cibles selectionnables.";
}

function formatMappingSuggestionV2OutcomeExplanation(outcome: MappingSuggestionV2Outcome) {
  if (outcome === "SUGGESTION") {
    return "Proposition locale a verifier; la simulation ne decide rien.";
  }

  if (outcome === "ABSTENTION") {
    return "Aucune proposition locale exploitable; l'affectation reste manuelle.";
  }

  if (outcome === "PRECONDITION_BLOCK") {
    return "Blocage de precondition avant toute proposition; action manuelle requise.";
  }

  if (outcome === "POLICY_BLOCK") {
    return "Demande hors cadre de la simulation locale; action manuelle requise.";
  }

  return "Simulation locale degradee; action manuelle requise.";
}

function countMappingSuggestionV2Outcomes(items: MappingSuggestionV2[]) {
  const counts: Record<MappingSuggestionV2Outcome, number> = {
    SUGGESTION: 0,
    ABSTENTION: 0,
    PRECONDITION_BLOCK: 0,
    POLICY_BLOCK: 0,
    TECHNICAL_DEGRADATION: 0
  };

  for (const item of items) {
    counts[item.outcome] += 1;
  }

  return counts;
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border bg-muted/30 p-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-2 min-w-0 break-words text-sm font-medium tabular-nums text-foreground">
        {value}
      </dd>
    </div>
  );
}

function MetricItem({ label, value }: { label: string; value: string }) {
  return <DetailItem label={label} value={value} />;
}

function StateMessage({ text }: { text: string }) {
  return (
    <div aria-live="polite" className="grid gap-2">
      <p className="label-eyebrow">Statut de revue</p>
      <p className="text-lg font-semibold text-foreground">{text}</p>
    </div>
  );
}

function DecisionStatus({ state }: { state: DecisionReviewState }) {
  if (state.kind === "idle") {
    return null;
  }

  if (state.kind === "submitting") {
    return (
      <p aria-live="polite" className="text-sm font-medium text-foreground">
        Decision humaine en cours : {formatDecisionLabel(state.decision)}.
      </p>
    );
  }

  if (state.kind === "success") {
    return (
      <div aria-live="polite" className="grid gap-2 text-sm font-medium text-foreground">
        <p>
          Decision humaine enregistree : {formatDecisionLabel(state.result.decision)}.{" "}
          {formatDecisionResultKind(state.result.resultKind)}.
        </p>
        {state.refreshSuggestionsFailed ? <p>rafraichissement suggestions impossible</p> : null}
        {state.manualMappingRefreshWarnings.mappingFailed ? (
          <p>rafraichissement mapping impossible</p>
        ) : null}
        {state.manualMappingRefreshWarnings.controlsFailed ? (
          <p>rafraichissement controles impossible</p>
        ) : null}
        {state.manualMappingRefreshWarnings.financialSummaryFailed ? (
          <p>rafraichissement synthese financiere impossible</p>
        ) : null}
        {state.manualMappingRefreshWarnings.financialStatementsFailed ? (
          <p>rafraichissement etats financiers impossible</p>
        ) : null}
        {state.manualMappingRefreshWarnings.workpapersFailed ? (
          <p>rafraichissement justifications impossible</p>
        ) : null}
      </div>
    );
  }

  return (
    <p aria-live="polite" className="text-sm font-medium text-foreground">
      {formatDecisionState(state)}
    </p>
  );
}

function RetainedDecisionStatuses({
  decisionStateByAccount,
  visibleAccountCodes
}: {
  decisionStateByAccount: Record<string, DecisionReviewState | undefined>;
  visibleAccountCodes: Set<string>;
}) {
  const retainedStates: Array<[string, DecisionReviewState]> = [];

  Object.entries(decisionStateByAccount).forEach(([accountCode, state]) => {
    if (state !== undefined && state.kind !== "idle" && !visibleAccountCodes.has(accountCode)) {
      retainedStates.push([accountCode, state]);
    }
  });

  if (retainedStates.length === 0) {
    return null;
  }

  return (
    <div className="grid gap-3 rounded-lg border bg-background/80 p-4">
      <h5 className="text-sm font-semibold text-foreground">Decision humaine</h5>
      {retainedStates.map(([accountCode, state]) => (
        <div className="grid gap-1" key={accountCode}>
          <p className="text-sm text-muted-foreground">compte {accountCode}</p>
          <DecisionStatus state={state} />
        </div>
      ))}
    </div>
  );
}

function formatShellState(
  state: Exclude<MappingSuggestionsShellState, { kind: "loading" | "ready" }>
) {
  if (state.kind === "auth_required") {
    return "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.";
  }

  if (state.kind === "forbidden") {
    return "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.";
  }

  if (state.kind === "not_found") {
    return "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.";
  }

  if (state.kind === "network_error") {
    return "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.";
  }

  if (state.kind === "timeout") {
    return "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.";
  }

  return "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.";
}

function formatDecisionState(
  state: Exclude<DecisionReviewState, { kind: "idle" | "submitting" | "success" }>
) {
  if (state.kind === "bad_request") {
    return "Decision humaine impossible avec ces informations.";
  }

  if (state.kind === "auth_required") {
    return "Decision humaine indisponible pour le moment. Continuez avec le mapping manuel.";
  }

  if (state.kind === "forbidden") {
    return "Decision humaine indisponible pour le moment. Continuez avec le mapping manuel.";
  }

  if (state.kind === "not_found") {
    return "Suggestion indisponible pour cette decision. Continuez avec le mapping manuel.";
  }

  if (state.kind === "conflict") {
    return state.result === null
      ? "Suggestion modifiee ou plus disponible pour decision. Relisez le mapping manuel avant de continuer."
      : formatDecisionResultKind(state.result.resultKind);
  }

  if (state.kind === "server_error") {
    return "Résultat de la décision à vérifier. Relisez la proposition avant de reprendre.";
  }

  if (state.kind === "network_error") {
    return "Résultat de la décision à vérifier. Relisez la proposition avant de reprendre.";
  }

  if (state.kind === "timeout") {
    return "Résultat de la décision à vérifier. Relisez la proposition avant de reprendre.";
  }

  if (state.kind === "invalid_payload") {
    return "Decision humaine bloquee par securite. Continuez avec le mapping manuel.";
  }

  return "Decision humaine indisponible pour le moment. Continuez avec le mapping manuel.";
}

function formatConfidence(confidence: number) {
  return `${Math.round(confidence * 100)} %`;
}

function formatSuggestionCount(count: number) {
  if (count === 0) {
    return "aucune";
  }

  if (count === 1) {
    return "1 suggestion";
  }

  return `${count} suggestions`;
}

function formatLocalResultCount(count: number) {
  if (count === 0) {
    return "aucun";
  }

  if (count === 1) {
    return "1 resultat";
  }

  return `${count} resultats`;
}

function formatEvidenceType(type: MappingSuggestion["evidence"][number]["type"]) {
  if (type === "ACCOUNT_LABEL") {
    return "Libelle du compte";
  }

  if (type === "BALANCE_IMPORT_LINE") {
    return "Ligne de balance";
  }

  if (type === "TARGET_TAXONOMY") {
    return "Taxonomie de mapping";
  }

  if (type === "HISTORICAL_MAPPING") {
    return "Mapping historique";
  }

  if (type === "RULE_DOC") {
    return "Regle documentee";
  }

  return "Modele de note";
}

function formatEvidenceReference(evidence: MappingSuggestion["evidence"][number]) {
  if (
    evidence.type === "ACCOUNT_LABEL" ||
    evidence.type === "BALANCE_IMPORT_LINE"
  ) {
    const lineRef = getLastReferenceSegment(evidence.ref);
    return lineRef === undefined || lineRef.length === 0
      ? "ligne de balance"
      : `ligne de balance ${lineRef}`;
  }

  if (evidence.type === "TARGET_TAXONOMY") {
    const targetCode = getLastReferenceSegment(evidence.ref);
    return targetCode === undefined || targetCode.length === 0
      ? "cible de mapping"
      : `cible ${targetCode}`;
  }

  return "preuve rattachee";
}

function getLastReferenceSegment(reference: string) {
  const segments = reference.split(":");
  return segments[segments.length - 1];
}

function formatMappingSuggestionError(error: MappingSuggestionError) {
  if (error.code === "AI_MAPPING_SUGGESTIONS_DISABLED") {
    return "Suggestions desactivees pour cette demo locale. Continuez avec le mapping manuel.";
  }

  if (error.code === "NO_LATEST_IMPORT") {
    return "Import balance requis avant de preparer des suggestions. Le mapping manuel reste disponible.";
  }

  if (error.code === "PARTIAL_SUGGESTIONS") {
    return "Certaines lignes n'ont pas assez de preuves pour une suggestion. Revoyez-les dans le mapping manuel.";
  }

  if (error.code === "INSUFFICIENT_EVIDENCE") {
    return "Preuves insuffisantes pour preparer des suggestions. Continuez avec le mapping manuel.";
  }

  if (error.code === "ARCHIVED_READ_ONLY") {
    return "Dossier archive : lecture seule. Aucune decision automatique.";
  }

  return "Suggestions indisponibles pour le moment. Le mapping manuel reste utilisable.";
}

function formatDecisionLabel(decision: MappingSuggestionDecision) {
  if (decision === "ACCEPT") {
    return "accepter";
  }

  if (decision === "CORRECT") {
    return "corriger";
  }

  return "rejeter";
}

function formatDecisionResultKind(resultKind: MappingSuggestionDecisionResult["resultKind"]) {
  if (resultKind === "MANUAL_MAPPING_CREATED") {
    return "Mapping manuel cree apres validation humaine";
  }

  if (resultKind === "MANUAL_MAPPING_UPDATED") {
    return "Mapping manuel mis a jour apres validation humaine";
  }

  if (resultKind === "MANUAL_MAPPING_NOOP") {
    return "Aucun changement de mapping manuel necessaire";
  }

  if (resultKind === "REJECT_RECORDED") {
    return "Rejet enregistre pour revue";
  }

  if (resultKind === "CONFLICT_ARCHIVED") {
    return "Dossier archive : decision non appliquee";
  }

  if (resultKind === "CONFLICT_NO_IMPORT") {
    return "Import courant requis avant decision";
  }

  if (resultKind === "CONFLICT_FLAG_OFF") {
    return "Suggestions desactivees pour cette demo locale";
  }

  if (resultKind === "CONFLICT_NON_DECISIONABLE") {
    return "Suggestion non disponible pour decision";
  }

  if (resultKind === "CONFLICT_SUGGESTION_ABSENT") {
    return "Suggestion absente de la derniere lecture";
  }

  if (resultKind === "CONFLICT_FINGERPRINT_MISMATCH") {
    return "Suggestion modifiee depuis la derniere lecture";
  }

  if (resultKind === "CONFLICT_STALE_IMPORT") {
    return "Import plus recent detecte avant decision";
  }

  if (resultKind === "CONFLICT_ACCOUNT_ABSENT") {
    return "Compte absent du dernier import";
  }

  if (resultKind === "CONFLICT_TARGET_MISMATCH") {
    return "Cible de mapping incoherente avec la suggestion";
  }

  return "Cible non selectionnable pour le mapping manuel";
}

function buildDecisionRequest(
  readModel: MappingSuggestionsReadModel,
  suggestion: MappingSuggestion,
  decision: MappingSuggestionDecision,
  correctTargetCode: string,
  reviewComment: string,
  selectableTargets: AiMappingSuggestionReviewTarget[]
): MappingSuggestionDecisionRequest | null {
  if (
    readModel.latestImportVersion === null ||
    !["READY", "PARTIAL"].includes(readModel.state)
  ) {
    return null;
  }

  const trimmedComment = reviewComment.trim();

  if (trimmedComment.length > 600) {
    return null;
  }

  const base = {
    latestImportVersion: readModel.latestImportVersion,
    suggestionFingerprint: suggestion.suggestionFingerprint,
    ...(trimmedComment.length === 0 ? {} : { reviewComment: trimmedComment })
  };

  if (decision === "ACCEPT") {
    return {
      ...base,
      decision,
      targetCode: suggestion.suggestedTargetCode
    };
  }

  if (decision === "REJECT") {
    return {
      ...base,
      decision
    };
  }

  const selectableTargetCodes = new Set(
    selectableTargets.filter((target) => target.selectable).map((target) => target.code)
  );

  if (
    correctTargetCode === "" ||
    correctTargetCode === suggestion.suggestedTargetCode ||
    !selectableTargetCodes.has(correctTargetCode)
  ) {
    return null;
  }

  return {
    ...base,
    decision,
    targetCode: correctTargetCode
  };
}

function createCanonicalDecisionPayload(
  accountCode: string,
  decisionRequest: MappingSuggestionDecisionRequest
) {
  return JSON.stringify({
    accountCode,
    decision: decisionRequest.decision,
    latestImportVersion: decisionRequest.latestImportVersion,
    suggestionFingerprint: decisionRequest.suggestionFingerprint,
    targetCode: "targetCode" in decisionRequest ? decisionRequest.targetCode : null,
    reviewComment: decisionRequest.reviewComment?.trim() ?? null
  });
}

function shouldReuseDecisionAttemptForRetry(
  result: Exclude<MappingSuggestionDecisionState, { kind: "success" }>
) {
  return (
    result.kind === "network_error" ||
    result.kind === "timeout" ||
    result.kind === "server_error"
  );
}

function isManualMappingMutationResult(result: MappingSuggestionDecisionResult) {
  return (
    result.resultKind === "MANUAL_MAPPING_CREATED" ||
    result.resultKind === "MANUAL_MAPPING_UPDATED"
  );
}

function formatTargetOption(target: AiMappingSuggestionReviewTarget) {
  return `${target.label} (${target.code})`;
}
