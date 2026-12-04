import {OriginalViewer, isOriginalPreviewable, useOriginalUrl, type OriginalPreview} from "./workpapers-panel/original-viewer";
import {ClosingActivityPanel} from "./closing-activity-panel";
import {useUnsavedWork} from "./dossier-view-preferences";
import {DocumentLibraryPanel} from "./document-library-panel";
import type { ChangeEvent } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import type { ClosingFolderSummary } from "../lib/api/closing-folders";
import type { ActiveTenant, EffectiveRolesHint } from "../lib/api/me";
import { captureSessionGuard } from "../lib/api/http";
import {
  downloadWorkpaperDocument,
  loadWorkpapersShellState,
  reviewDocumentVerificationDecision,
  reviewWorkpaperDecision,
  uploadWorkpaperDocument,
  upsertWorkpaper,
  type WorkpaperReadModelItem, type WorkpapersShellState
} from "../lib/api/workpapers";
import {
  getFallbackDocumentFileName,
  getFallbackDocumentMediaType,
  resolveDocumentDownloadFileName,
  resolveDocumentDownloadMediaType,
  triggerDocumentDownload
} from "./workpapers-panel/download";
import {
  clearDocumentDecisionStateForDocument,
  clearDocumentUploadStateForAnchor,
  clearWorkpaperDecisionStateForAnchor,
  createWorkpaperEvidencePayload,
  canMarkWorkpaperReviewed,
  findCurrentDocumentInWorkpapers,
  findDocumentInWorkpapers,
  getDocumentDecisionDraft,
  getDocumentUploadDraft,
  getReadableDocumentId,
  getWorkpaperDecisionDraft,
  getWorkpaperDraft,
  hasDocumentReadableRole,
  hasDocumentReviewerRole,
  hasWorkpaperReviewerRole,
  hasWorkpaperDraftChanges,
  hasWorkpaperWritableRole,
  isDocumentVerificationDecision,
  isMakerWorkpaperStatus,
  isWorkpaperReviewDecision,
  isWorkpaperDocumentUploadEditable,
  isWorkpaperMakerEditable,
  validateDocumentUploadDraft
} from "./workpapers-panel/model";
import {
  mapDocumentDecisionResult,
  mapDocumentDownloadResult,
  mapDocumentUploadResult,
  mapWorkpaperDecisionResult,
  mapWorkpaperMutationResult
} from "./workpapers-panel/status-lines";
import type {
  DocumentDecisionDraft,
  DocumentDecisionState,
  DocumentDownloadState,
  DocumentUploadDraft,
  DocumentUploadState,
  WorkpaperDecisionDraft,
  WorkpaperDecisionState,
  WorkpaperDraft,
  WorkpaperMutationState
} from "./workpapers-panel/types";
import type { ManualMappingProjection } from "../lib/api/manual-mapping";
import { WorkpaperIndex } from "./workpaper-index";
import { WorkpapersSlot } from "./workpapers-panel/view";

type EditedNote = WorkpaperDraft & { origin: string };

function noteOrigin(item: WorkpaperReadModelItem, version: number|null|undefined) {
  return JSON.stringify([version, item.currentBasis, item.isCurrentStructure, item.workpaper?.id,
    item.workpaper?.status, item.workpaper?.noteText, item.workpaper?.updatedAt, item.workpaper?.reviewComment]);
}

function withoutDraft<T>(drafts: Record<string,T>, key: string) {
  if (!(key in drafts)) return drafts;
  const next = {...drafts};
  delete next[key];
  return next;
}

type WorkpapersPanelProps = {
  refreshEpoch?:number;
  workspaceReads?: {current:number};
  active?:boolean;queueRequest?:string;currency?:string|null;activityEnabled?:boolean;libraryEnabled?:boolean;
  mapping?: ManualMappingProjection | null;
  requestedAccount?: string | null;
  requestedAnchor?: string|null; requestedDocument?: string|null;
  onReloaded?: (fresh:WorkpapersShellState)=>void;
  activeTenant: ActiveTenant;
  closingFolder: ClosingFolderSummary;
  closingFolderId: string;
  effectiveRoles: EffectiveRolesHint;
  initialState: WorkpapersShellState;
};

export function WorkpapersPanel({
  activeTenant,
  closingFolder,
  closingFolderId,
  effectiveRoles,
  initialState, refreshEpoch=0, workspaceReads, mapping, active=true,queueRequest,currency,activityEnabled,libraryEnabled, requestedAccount, requestedAnchor, requestedDocument, onReloaded
}: WorkpapersPanelProps) {
  const [batchReceipt,setBatchReceipt]=useState<{anchor:string;name:string;status:string}[]>([]);
  const uploadGeneration=useRef(0);
  const localReads = useRef(0);
  const readGeneration = workspaceReads ?? localReads;
  useLayoutEffect(() => {
    const scope = uploadGeneration;
    return () => { scope.current++; };
  }, [activeTenant.tenantId, closingFolderId]);
  useLayoutEffect(() => { if (!workspaceReads) localReads.current++; }, [refreshEpoch, initialState, workspaceReads]);
  const [workpapersStateOverride, setWorkpapersStateOverride] =
    useState<WorkpapersShellState | null>(null);
  const [workpaperDrafts, setWorkpaperDrafts] = useState<Record<string, EditedNote>>({});
  const [documentUploadDrafts, setDocumentUploadDrafts] = useState<
    Record<string, DocumentUploadDraft>
  >({});
  const [documentDecisionDrafts, setDocumentDecisionDrafts] = useState<
    Record<string, DocumentDecisionDraft>
  >({});
  const [workpaperDecisionDrafts, setWorkpaperDecisionDrafts] = useState<
    Record<string, WorkpaperDecisionDraft>
  >({});
  const [workpaperMutationState, setWorkpaperMutationState] =
    useState<WorkpaperMutationState>({ kind: "idle" });
  const [documentUploadState, setDocumentUploadState] = useState<DocumentUploadState>({
    kind: "idle"
  });
  const [documentDownloadState, setDocumentDownloadState] = useState<DocumentDownloadState>({
    kind: "idle"
  });
  const [documentDecisionState, setDocumentDecisionState] = useState<DocumentDecisionState>({
    kind: "idle"
  });
  const [workpaperDecisionState, setWorkpaperDecisionState] = useState<WorkpaperDecisionState>({
    kind: "idle"
  });
  const workpaperMutationInFlightRef = useRef(false);
  const documentUploadInFlightRef = useRef(false);
  const documentDownloadInFlightRef = useRef<symbol | null>(null);
  const documentDecisionInFlightRef = useRef(false);
  const workpaperDecisionInFlightRef = useRef(false);
  const workpapersState = onReloaded ? initialState : workpapersStateOverride ?? initialState;
  const [selection, setSelection] = useState<{kind:"account"|"anchor";code:string;basis:number|null}|null>(null);
  const [dismissed, setDismissed] = useState<string|null>(null);
  const ready = workpapersState.kind === "ready" ? workpapersState.workpapers : null;
  useUnsavedWork(Object.keys(workpaperDrafts).length > 0);
  const conflicts = ready ? Object.entries(workpaperDrafts).filter(([anchor, draft]) => {
    const item = ready.items.find(row => row.anchorCode === anchor);
    return draft.comparisonRequired || !item || draft.origin !== noteOrigin(item, ready.latestImportVersion);
  }) : [];
  const displayedDrafts: Record<string,WorkpaperDraft> = {...workpaperDrafts};
  for (const [code, draft] of conflicts) displayedDrafts[code] = {...draft,comparisonRequired:true};
  const indexed = !!ready && (ready.items.some(item=>item.accountCodes !== undefined) || !!requestedAccount || !!requestedAnchor);
  const basis = ready?.latestImportVersion ?? null;
  const requested = requestedAccount ?? requestedAnchor;
  const request = requested && dismissed !== requested ? requested : null;
  const selected = request ? {kind:requestedAccount ? "account" as const : "anchor" as const,code:request,basis} : selection;
  const matches = !selected || !ready || selected.basis !== basis ? [] : ready.items.filter(i => i.isCurrentStructure && (
    selected.kind === "anchor" ? i.anchorCode === selected.code : i.accountCodes?.includes(selected.code)));
  const assigned = selected?.kind === "account" ? mapping?.mappings.find(m=>m.accountCode === selected.code) : undefined;
  const target = assigned ? mapping?.targets.find(t=>t.code===assigned.targetCode) : undefined;
  const anchor = matches[0];
  const compatible = !selected || selected.kind === "anchor" || (mapping?.latestImportVersion === basis && !!target && !!anchor && (
    anchor.breakdownType === "SECTION" ? target.sectionCode === anchor.anchorCode :
      target.deprecated === true && target.code === target.summaryBucketCode && target.sectionCode === target.code &&
        anchor.summaryBucketCode === target.code
  ));
  const activeAnchor = compatible && matches.length === 1 ? matches[0]!.anchorCode : null;

  const focusDocument = requestedDocument && activeAnchor && matches[0]?.documents.some(doc=>getReadableDocumentId(doc)===requestedDocument) ? requestedDocument : null;
  useEffect(()=>{
    if (focusDocument) {
      document.getElementById("review-doc-"+focusDocument)?.focus();
    }
  },[focusDocument]);

  function editNote(anchorCode: string, update: Partial<WorkpaperDraft>) {
    const item = ready?.items.find(row => row.anchorCode === anchorCode);
    if (!item || !ready) return;
    setWorkpaperDrafts(current => {
      const draft = {...getWorkpaperDraft(current,item), ...update};
      const saved = getWorkpaperDraft({},item);
      if (draft.noteText === saved.noteText && draft.status === saved.status) return withoutDraft(current,anchorCode);
      return {...current, [anchorCode]: {...draft, origin:current[anchorCode]?.origin ?? noteOrigin(item,ready.latestImportVersion)}};
    });
  }
  function handleWorkpaperNoteChange(anchorCode:string, noteText:string) {
    editNote(anchorCode,{noteText});
  }
  function handleWorkpaperStatusChange(anchorCode:string, status:string) {
    if (isMakerWorkpaperStatus(status)) editNote(anchorCode,{status});
  }

  function handleDocumentUploadFileChange(
    anchorCode: string,
    event: ChangeEvent<HTMLInputElement>
  ) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    const item = workpapersState.workpapers.items.find(
      (candidate) => candidate.anchorCode === anchorCode
    );

    if (item === undefined) {
      return;
    }

    const files = event.currentTarget.files;
    const selectedFileCount = files?.length ?? 0;
    const selectedFile = files?.[0] ?? null;
    const selectedFiles=files?Array.from(files):[];
    setBatchReceipt([]);

    setDocumentUploadDrafts((currentDrafts) => ({
      ...currentDrafts,
      [anchorCode]: {
        ...getDocumentUploadDraft(currentDrafts, item),
        files:selectedFiles,
        file: selectedFile,
        selectedFileCount
      }
    }));
    setDocumentUploadState((currentState) =>
      clearDocumentUploadStateForAnchor(currentState, anchorCode)
    );
  }

  function handleDocumentUploadSourceLabelChange(anchorCode: string, sourceLabel: string) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    const item = workpapersState.workpapers.items.find(
      (candidate) => candidate.anchorCode === anchorCode
    );

    if (item === undefined) {
      return;
    }

    setDocumentUploadDrafts((currentDrafts) => ({
      ...currentDrafts,
      [anchorCode]: {
        ...getDocumentUploadDraft(currentDrafts, item),
        sourceLabel
      }
    }));
    setDocumentUploadState((currentState) =>
      clearDocumentUploadStateForAnchor(currentState, anchorCode)
    );
  }

  function handleDocumentUploadDateChange(anchorCode: string, documentDate: string) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    const item = workpapersState.workpapers.items.find(
      (candidate) => candidate.anchorCode === anchorCode
    );

    if (item === undefined) {
      return;
    }

    setDocumentUploadDrafts((currentDrafts) => ({
      ...currentDrafts,
      [anchorCode]: {
        ...getDocumentUploadDraft(currentDrafts, item),
        documentDate
      }
    }));
    setDocumentUploadState((currentState) =>
      clearDocumentUploadStateForAnchor(currentState, anchorCode)
    );
  }

  const latestSave=useRef(handleSaveWorkpaper);
  useEffect(()=>{latestSave.current=handleSaveWorkpaper;});
  const lastAutomatic=useRef("");
  const editableAnchor=active && activeAnchor ? ready?.items.find(i=>i.anchorCode===activeAnchor) : undefined;
  const localNote=editableAnchor && workpaperDrafts[editableAnchor.anchorCode];
  const automatic=editableAnchor?.workpaper?.status==="DRAFT" && editableAnchor.currentBasis && localNote?.status==="DRAFT" && !localNote.comparisonRequired && localNote.origin === noteOrigin(editableAnchor,ready?.latestImportVersion) && localNote.noteText.trim() && hasWorkpaperDraftChanges(editableAnchor,localNote)
    ? JSON.stringify([editableAnchor.anchorCode,editableAnchor.currentBasis,localNote.noteText]) : "";
  useEffect(()=>{
    if(!automatic || !activeAnchor || lastAutomatic.current===automatic || workpaperMutationState.kind==="submitting")return;
    const timer=window.setTimeout(()=>{
      if(workpaperMutationInFlightRef.current || documentUploadInFlightRef.current || documentDecisionInFlightRef.current || workpaperDecisionInFlightRef.current)return;
      lastAutomatic.current=automatic;void latestSave.current(activeAnchor,true);
    },1500);
    return ()=>window.clearTimeout(timer);
  },[automatic,activeAnchor,workpaperMutationState.kind]);

  async function handleSaveWorkpaper(anchorCode: string, automaticSave=false, confirmOrigin?:string) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    if (
      documentUploadInFlightRef.current ||
      documentDecisionInFlightRef.current ||
      workpaperDecisionInFlightRef.current ||
      workpaperMutationInFlightRef.current
    ) {
      return;
    }

    const workpapers = workpapersState.workpapers;

    if (workpapers.closingFolderStatus === "ARCHIVED") {
      setWorkpaperMutationState({ kind: "read_only_archived" });
      return;
    }

    if (workpapers.readiness !== "READY") {
      setWorkpaperMutationState({ kind: "read_only_not_ready" });
      return;
    }

    if (!hasWorkpaperWritableRole(effectiveRoles)) {
      setWorkpaperMutationState({ kind: "read_only_role" });
      return;
    }

    const currentItem = workpapers.items.find((item) => item.anchorCode === anchorCode);

    if (currentItem === undefined) {
      const staleItem = workpapers.staleWorkpapers.find((item) => item.anchorCode === anchorCode);
      setWorkpaperMutationState(
        staleItem === undefined ? { kind: "unexpected" } : { kind: "stale_read_only" }
      );
      return;
    }

    if (!currentItem.isCurrentStructure) {
      setWorkpaperMutationState({ kind: "stale_read_only" });
      return;
    }

    if (!isWorkpaperMakerEditable(currentItem)) {
      setWorkpaperMutationState({ kind: "item_read_only" });
      return;
    }

    const draft = getWorkpaperDraft(workpaperDrafts, currentItem);
    const currentOrigin = noteOrigin(currentItem,workpapers.latestImportVersion);
    const local = workpaperDrafts[anchorCode];
    if (local && (local.comparisonRequired || local.origin !== currentOrigin) && confirmOrigin !== currentOrigin) {
      setWorkpaperMutationState({kind:"conflict_other"});
      return;
    }
    const trimmedNoteText = draft.noteText.trim();

    if (!isMakerWorkpaperStatus(draft.status) || trimmedNoteText.length === 0) {
      setWorkpaperMutationState({ kind: "invalid_workpaper" });
      return;
    }

    const evidences = createWorkpaperEvidencePayload(currentItem);

    if (evidences === null) {
      setWorkpaperMutationState({ kind: "invalid_workpapers_payload" });
      return;
    }

    if (currentItem.workpaper !== null && !hasWorkpaperDraftChanges(currentItem, draft)) {
      return;
    }

    workpaperMutationInFlightRef.current = true;
    setWorkpaperMutationState({ kind: "submitting",automaticAnchor:automaticSave?anchorCode:undefined });

    if(!automaticSave) lastAutomatic.current=automatic;
    const generation=uploadGeneration.current;
    const result = await upsertWorkpaper(closingFolderId, activeTenant, {
      ...(automaticSave?{expectedStatus:"DRAFT" as const}:{}),
      anchorCode,
      expectedBasis:currentItem.currentBasis ?? undefined,
      noteText: trimmedNoteText,
      status: draft.status,
      evidences
    });

    if(generation!==uploadGeneration.current)return;
    if (result.kind === "success") {
      await refreshWorkpapersAfterWorkpaperMutation(anchorCode,draft,generation);
      return;
    }

    workpaperMutationInFlightRef.current = false;
    setWorkpaperMutationState(mapWorkpaperMutationResult(result));
    if (result.kind === "conflict_other" && currentItem.currentBasis) await reloadAfterMutation(generation);
  }

  async function handleDocumentUpload(anchorCode: string) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    if (
      workpaperMutationInFlightRef.current ||
      documentDecisionInFlightRef.current ||
      workpaperDecisionInFlightRef.current ||
      documentUploadInFlightRef.current
    ) {
      return;
    }

    const workpapers = workpapersState.workpapers;
    const currentItem = workpapers.items.find((item) => item.anchorCode === anchorCode);

    if (currentItem === undefined || !currentItem.isCurrentStructure) {
      setDocumentUploadState({ kind: "unexpected", anchorCode });
      return;
    }

    if (currentItem.workpaper === null) {
      return;
    }

    if (!isWorkpaperDocumentUploadEditable(currentItem)) {
      setDocumentUploadState({ kind: "conflict_workpaper_read_only", anchorCode });
      return;
    }

    const draft = getDocumentUploadDraft(documentUploadDrafts, currentItem);
    const validation = validateDocumentUploadDraft(draft);

    if (validation.kind !== "valid") {
      return;
    }

    const generation=uploadGeneration.current;
    documentUploadInFlightRef.current = true;
    setDocumentUploadState({ kind: "submitting", anchorCode });

    if(draft.files && draft.files.length>1) {
      const receipt=draft.files.map(file=>({anchor:anchorCode,name:file.name,status:"À déposer"}));
      const publish=()=>setBatchReceipt(receipt.map(item=>({...item})));
      let saved=false;
      try {
        for(const [i,file] of draft.files.entries()) {
          if(generation!==uploadGeneration.current)return;
          receipt[i].status="Dépôt en cours";publish();
          const result=await uploadWorkpaperDocument(closingFolderId,activeTenant,{anchorCode,file,sourceLabel:validation.sourceLabel,documentDate:validation.documentDate});
          if(generation!==uploadGeneration.current)return;
          if(result.kind==="success") {saved=true;receipt[i].status="Déposée";}
          else {
            const unknown=["timeout","network_error","invalid_payload","unexpected","server_error"].includes(result.kind);
            receipt[i].status=unknown?"Résultat non confirmé · consulter le dossier":"Dépôt refusé";
            if(unknown || result.kind==="auth_required" || result.kind==="forbidden") {
              for(const remaining of receipt.slice(i+1))remaining.status="Non envoyée";
              publish();break;
            }
          }
          publish();
        }
        if(saved)await refreshWorkpapersAfterDocumentUpload(anchorCode, generation);
        else setDocumentUploadState({kind:"idle"});
        if(generation===uploadGeneration.current)setDocumentUploadDrafts(current=>current[anchorCode]===draft?withoutDraft(current,anchorCode):current);
      } finally {if(generation===uploadGeneration.current) documentUploadInFlightRef.current=false;}
      return;
    }
    const result = await uploadWorkpaperDocument(closingFolderId, activeTenant, {
      anchorCode,
      file: validation.file,
      sourceLabel: validation.sourceLabel,
      documentDate: validation.documentDate
    });

    if (generation!==uploadGeneration.current) return;
    if (result.kind === "success") {
      setDocumentUploadDrafts(current=>current[anchorCode]===draft?withoutDraft(current,anchorCode):current);
      setDocumentUploadState({ kind: "success", anchorCode, refreshFailed: false });
      await refreshWorkpapersAfterDocumentUpload(anchorCode, generation);
      return;
    }

    documentUploadInFlightRef.current = false;
    setDocumentUploadState(mapDocumentUploadResult(result, anchorCode));
  }

  const [original,setOriginal]=useState<OriginalPreview|null>(null);
  useOriginalUrl(original);
  async function handleDocumentDownload(documentId: string,preview=false, opener?:HTMLElement) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    if (
      documentDownloadInFlightRef.current ||
      documentDecisionInFlightRef.current ||
      workpaperDecisionInFlightRef.current
    ) {
      return;
    }

    if (!hasDocumentReadableRole(effectiveRoles)) {
      setDocumentDownloadState({ kind: "local_invalid", documentId });
      return;
    }

    const resolvedDocument = findDocumentInWorkpapers(workpapersState.workpapers, documentId);

    if (resolvedDocument === null) {
      setDocumentDownloadState({ kind: "local_invalid", documentId });
      return;
    }

    const sessionCurrent = captureSessionGuard(), generation=uploadGeneration.current;
    const isCurrentSession=()=>sessionCurrent() && generation===uploadGeneration.current;
    const attempt = Symbol();
    documentDownloadInFlightRef.current = attempt;
    setDocumentDownloadState({ kind: "submitting", documentId });

    try {
      const result = await downloadWorkpaperDocument(closingFolderId, activeTenant, { documentId });

      if (!isCurrentSession()) {
        return;
      }

      if (result.kind === "success") {
        const mediaType = resolveDocumentDownloadMediaType(
          result.contentType,
          getFallbackDocumentMediaType(resolvedDocument.document)
        );
        const fileName = resolveDocumentDownloadFileName(
          result.contentDisposition,
          getFallbackDocumentFileName(resolvedDocument.document),
          documentId
        );

        if (!isCurrentSession()) {
          return;
        }
        if(preview && mediaType && await isOriginalPreviewable(mediaType,result.blob)){
          if(!isCurrentSession()) return;
          const url=URL.createObjectURL(new Blob([result.blob],{type:mediaType}));
          setOriginal({url,type:mediaType,name:fileName,opener:opener??null});
        } else if(isCurrentSession()) triggerDocumentDownload(result.blob, mediaType, fileName);

        if (isCurrentSession()) {
          setDocumentDownloadState({ kind: "idle" });
        }
        return;
      }

      setDocumentDownloadState(mapDocumentDownloadResult(result, documentId));
    } catch {
      if (isCurrentSession()) {
        setDocumentDownloadState({ kind: "unexpected", documentId });
      }
    } finally {
      if (documentDownloadInFlightRef.current === attempt) {
        documentDownloadInFlightRef.current = null;
      }
    }
  }

  function handleDocumentDecisionChange(documentId: string, decision: string) {
    if (workpapersState.kind !== "ready" || !isDocumentVerificationDecision(decision)) {
      return;
    }

    const resolvedDocument = findCurrentDocumentInWorkpapers(workpapersState.workpapers, documentId);

    if (resolvedDocument === null) {
      return;
    }

    setDocumentDecisionDrafts((currentDrafts) => ({
      ...currentDrafts,
      [documentId]: {
        ...getDocumentDecisionDraft(currentDrafts, resolvedDocument.document),
        decision
      }
    }));
    setDocumentDecisionState((currentState) =>
      clearDocumentDecisionStateForDocument(currentState, documentId)
    );
  }

  function handleDocumentDecisionCommentChange(documentId: string, comment: string) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    const resolvedDocument = findCurrentDocumentInWorkpapers(workpapersState.workpapers, documentId);

    if (resolvedDocument === null) {
      return;
    }

    setDocumentDecisionDrafts((currentDrafts) => ({
      ...currentDrafts,
      [documentId]: {
        ...getDocumentDecisionDraft(currentDrafts, resolvedDocument.document),
        comment
      }
    }));
    setDocumentDecisionState((currentState) =>
      clearDocumentDecisionStateForDocument(currentState, documentId)
    );
  }

  function handleWorkpaperDecisionChange(anchorCode: string, decision: string) {
    if (workpapersState.kind !== "ready" || !isWorkpaperReviewDecision(decision)) {
      return;
    }

    const item = workpapersState.workpapers.items.find(
      (candidate) => candidate.anchorCode === anchorCode
    );

    if (item === undefined) {
      return;
    }

    setWorkpaperDecisionDrafts((currentDrafts) => ({
      ...currentDrafts,
      [anchorCode]: {
        ...getWorkpaperDecisionDraft(currentDrafts, item),
        decision
      }
    }));
    setWorkpaperDecisionState((currentState) =>
      clearWorkpaperDecisionStateForAnchor(currentState, anchorCode)
    );
  }

  function handleWorkpaperDecisionCommentChange(anchorCode: string, comment: string) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    const item = workpapersState.workpapers.items.find(
      (candidate) => candidate.anchorCode === anchorCode
    );

    if (item === undefined) {
      return;
    }

    setWorkpaperDecisionDrafts((currentDrafts) => ({
      ...currentDrafts,
      [anchorCode]: {
        ...getWorkpaperDecisionDraft(currentDrafts, item),
        comment
      }
    }));
    setWorkpaperDecisionState((currentState) =>
      clearWorkpaperDecisionStateForAnchor(currentState, anchorCode)
    );
  }

  async function handleSaveDocumentDecision(documentId: string,anchorCode?:string) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    const workpapers = workpapersState.workpapers;

    if (workpapers.closingFolderStatus === "ARCHIVED") {
      setDocumentDecisionState({ kind: "read_only_archived", documentId });
      return;
    }

    if (workpapers.readiness !== "READY") {
      setDocumentDecisionState({ kind: "read_only_not_ready", documentId });
      return;
    }

    if (!hasDocumentReviewerRole(effectiveRoles)) {
      setDocumentDecisionState({ kind: "read_only_role", documentId });
      return;
    }

    const resolvedDocument = findCurrentDocumentInWorkpapers(anchorCode?{...workpapers,items:workpapers.items.filter(i=>i.anchorCode===anchorCode)}:workpapers, documentId);

    if (resolvedDocument === null || !resolvedDocument.item.isCurrentStructure) {
      setDocumentDecisionState({ kind: "local_invalid", documentId });
      return;
    }

    if (
      resolvedDocument.item.workpaper === null ||
      resolvedDocument.item.workpaper.status !== "READY_FOR_REVIEW"
    ) {
      setDocumentDecisionState({ kind: "workpaper_not_ready", documentId });
      return;
    }

    if (getReadableDocumentId(resolvedDocument.document) !== documentId) {
      setDocumentDecisionState({ kind: "local_invalid", documentId });
      return;
    }

    if (documentDecisionInFlightRef.current) {
      return;
    }

    const draft = getDocumentDecisionDraft(documentDecisionDrafts, resolvedDocument.document);

    if (!isDocumentVerificationDecision(draft.decision)) {
      setDocumentDecisionState({ kind: "unexpected", documentId });
      return;
    }

    const trimmedComment = draft.comment.trim();

    if (draft.decision === "REJECTED" && trimmedComment.length === 0) {
      setDocumentDecisionState({ kind: "comment_required", documentId });
      return;
    }

    const generation=uploadGeneration.current;
    documentDecisionInFlightRef.current = true;
    setDocumentDecisionState({ kind: "submitting", documentId });

    const result =
      draft.decision === "VERIFIED"
        ? await reviewDocumentVerificationDecision(closingFolderId, activeTenant, {
            documentId,
            ...(libraryEnabled?{anchorCode:resolvedDocument.item.anchorCode}:{}),
            decision: "VERIFIED"
          })
        : await reviewDocumentVerificationDecision(closingFolderId, activeTenant, {
            documentId,
            ...(libraryEnabled?{anchorCode:resolvedDocument.item.anchorCode}:{}),
            decision: "REJECTED",
            comment: trimmedComment
          });

    if (generation!==uploadGeneration.current) return;
    if (result.kind === "success") {
      setDocumentDecisionDrafts(current=>current[documentId]===draft?withoutDraft(current,documentId):current);
      setDocumentDecisionState({ kind: "success", documentId, refreshFailed: false });
      await refreshWorkpapersAfterDocumentDecision(documentId,generation);
      return;
    }

    documentDecisionInFlightRef.current = false;
    setDocumentDecisionState(mapDocumentDecisionResult(result, documentId));
  }

  async function handleSaveWorkpaperDecision(anchorCode: string) {
    if (workpapersState.kind !== "ready") {
      return;
    }

    const workpapers = workpapersState.workpapers;

    if (workpapers.closingFolderStatus === "ARCHIVED") {
      setWorkpaperDecisionState({ kind: "read_only_archived", anchorCode });
      return;
    }

    if (workpapers.readiness !== "READY") {
      setWorkpaperDecisionState({ kind: "read_only_not_ready", anchorCode });
      return;
    }

    if (!hasWorkpaperReviewerRole(effectiveRoles)) {
      setWorkpaperDecisionState({ kind: "read_only_role", anchorCode });
      return;
    }

    const currentItem = workpapers.items.find((item) => item.anchorCode === anchorCode);

    if (
      currentItem === undefined ||
      !currentItem.isCurrentStructure ||
      currentItem.workpaper === null ||
      currentItem.workpaper.status !== "READY_FOR_REVIEW"
    ) {
      setWorkpaperDecisionState({ kind: "unavailable_status", anchorCode });
      return;
    }

    if (
      workpaperMutationInFlightRef.current ||
      documentUploadInFlightRef.current ||
      documentDecisionInFlightRef.current ||
      workpaperDecisionInFlightRef.current
    ) {
      return;
    }

    const draft = getWorkpaperDecisionDraft(workpaperDecisionDrafts, currentItem);

    if (!isWorkpaperReviewDecision(draft.decision)) {
      setWorkpaperDecisionState({ kind: "unexpected", anchorCode });
      return;
    }

    if (draft.decision === "REVIEWED" && !canMarkWorkpaperReviewed(currentItem)) {
      setWorkpaperDecisionState({ kind: "mark_reviewed_blocked", anchorCode });
      return;
    }

    const trimmedComment = draft.comment.trim();

    if (draft.decision === "CHANGES_REQUESTED" && trimmedComment.length === 0) {
      setWorkpaperDecisionState({ kind: "comment_required", anchorCode });
      return;
    }

    const generation=uploadGeneration.current;
    workpaperDecisionInFlightRef.current = true;
    setWorkpaperDecisionState({ kind: "submitting", anchorCode });

    const result =
      draft.decision === "REVIEWED"
        ? await reviewWorkpaperDecision(closingFolderId, activeTenant, {
            anchorCode, expectedBasis:currentItem.currentBasis ?? undefined,
            decision: "REVIEWED"
          })
        : await reviewWorkpaperDecision(closingFolderId, activeTenant, {
            anchorCode, expectedBasis:currentItem.currentBasis ?? undefined,
            decision: "CHANGES_REQUESTED",
            comment: trimmedComment
          });

    if (generation!==uploadGeneration.current) return;
    if (result.kind === "success") {
      setWorkpaperDecisionDrafts(current=>current[anchorCode]===draft?withoutDraft(current,anchorCode):current);
      setWorkpaperDecisionState({ kind: "success", anchorCode, refreshFailed: false });
      await refreshWorkpapersAfterWorkpaperDecision(anchorCode,generation);
      return;
    }

    workpaperDecisionInFlightRef.current = false;
    setWorkpaperDecisionState(mapWorkpaperDecisionResult(result, anchorCode));
  }

  async function reloadAfterMutation(generation:number) {
    const request = ++readGeneration.current;
    const fresh = await loadWorkpapersShellState(closingFolderId,closingFolder,activeTenant);
    if (generation !== uploadGeneration.current || request !== readGeneration.current) return null;
    if (fresh.kind === "ready" || ["forbidden","not_found","auth_required"].includes(fresh.kind)) {
      setWorkpapersStateOverride(fresh);
    }
    onReloaded?.(fresh);
    return fresh;
  }

  useLayoutEffect(() => {
    if (!["forbidden","not_found","auth_required"].includes(workpapersState.kind)) return;
    uploadGeneration.current++;
    readGeneration.current++;
    workpaperMutationInFlightRef.current = false;
    documentUploadInFlightRef.current = false;
    documentDecisionInFlightRef.current = false;
    workpaperDecisionInFlightRef.current = false;
    documentDownloadInFlightRef.current = null;
    setWorkpaperMutationState({kind:"idle"});
    setDocumentDownloadState({kind:"idle"});
    setDocumentUploadState({kind:"idle"});
    setDocumentDecisionState({kind:"idle"});
    setWorkpaperDecisionState({kind:"idle"});
    setOriginal(null);
    setWorkpaperDrafts({});
    setDocumentUploadDrafts({});
    setWorkpaperDecisionDrafts({});
    setDocumentDecisionDrafts({});
    setBatchReceipt([]);
  }, [workpapersState.kind, readGeneration]);

  async function refreshWorkpapersAfterWorkpaperMutation(anchorCode:string, submitted:WorkpaperDraft, generation:number) {
    const fresh = await reloadAfterMutation(generation);
    if (generation !== uploadGeneration.current) return;
    workpaperMutationInFlightRef.current = false;
    const item = fresh?.kind === "ready" && fresh.workpapers.items.find(row=>row.anchorCode===anchorCode);
    if (fresh?.kind === "ready" && (!item || item.workpaper?.noteText !== submitted.noteText.trim() || item.workpaper.status !== submitted.status)) {
      setWorkpaperDrafts(current => current[anchorCode] ? {...current, [anchorCode]:{...current[anchorCode],comparisonRequired:true}} : current);
      setWorkpaperMutationState({kind:"save_diverged"});
      return;
    }
    if (item && fresh.kind === "ready") {
      const origin = noteOrigin(item,fresh.workpapers.latestImportVersion);
      setWorkpaperDrafts(current => {
        const draft = current[anchorCode];
        if (!draft) return current;
        return draft.noteText === submitted.noteText && draft.status === submitted.status
          ? withoutDraft(current,anchorCode) : {...current,[anchorCode]:{...draft,origin,comparisonRequired:false}};
      });
    }
    setWorkpaperMutationState({kind:"success",refreshFailed:fresh?.kind !== "ready"});
    setDocumentUploadState({kind:"idle"});
  }

  async function refreshWorkpapersAfterDocumentUpload(anchorCode:string, generation:number) {
    const fresh = await reloadAfterMutation(generation);
    if (generation !== uploadGeneration.current) return;
    documentUploadInFlightRef.current = false;
    setDocumentUploadState({kind:"success",anchorCode,refreshFailed:fresh?.kind !== "ready"});
  }

  async function refreshWorkpapersAfterDocumentDecision(documentId:string, generation:number) {
    const fresh = await reloadAfterMutation(generation);
    if (generation !== uploadGeneration.current) return;
    documentDecisionInFlightRef.current = false;
    setDocumentDecisionState({kind:"success",documentId,refreshFailed:fresh?.kind !== "ready"});
  }

  async function refreshWorkpapersAfterWorkpaperDecision(anchorCode:string, generation:number) {
    const fresh = await reloadAfterMutation(generation);
    if (generation !== uploadGeneration.current) return;
    workpaperDecisionInFlightRef.current = false;
    setWorkpaperDecisionState({kind:"success",anchorCode,refreshFailed:fresh?.kind !== "ready"});
  }

  return (
    <section aria-labelledby="justifications-preuves-heading" className="panel p-6">
      <div className="grid gap-6">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
          <div className="grid gap-2">
            <p className="label-eyebrow">Justifications / Preuves</p>
            <h3 className="text-xl font-semibold text-foreground" id="justifications-preuves-heading">
              Continuer les preuves
            </h3>
            <p className="max-w-3xl text-sm text-muted-foreground">
              Documenter les rubriques, joindre les pieces et envoyer les justifications pretes
              en revue humaine.
            </p>
          </div>
          <Button asChild>
            <a href="#justifications-preuves-current">Continuer les preuves</a>
          </Button>
        </div>
        {batchReceipt.length>0 && <section aria-label="Résultats du dépôt" role="status"><h4>Pièces de {batchReceipt[0].anchor}</h4><ul>
          {batchReceipt.map((r,i)=><li key={i}>{r.name} · {r.status}</li>)}</ul></section>}
        {ready && (indexed || libraryEnabled) && <WorkpaperIndex queueRequest={queueRequest} currency={currency} library={libraryEnabled?<DocumentLibraryPanel activityEnabled={activityEnabled} tenant={activeTenant} folder={closingFolderId}
          writable={ready.closingFolderStatus!=="ARCHIVED" && !!effectiveRoles?.some(role=>["MANAGER","ACCOUNTANT","ADMIN"].includes(role))}
          suggestedAnchor={activeAnchor} destinations={ready.items.flatMap(i=>i.isCurrentStructure && i.workpaper?.id?[{id:i.workpaper.id,anchor:i.anchorCode,label:i.anchorLabel,accounts:(i.accountCodes??[]).map(code=>code+" "+(mapping?.lines.find(l=>l.accountCode===code)?.accountLabel??"")).join(" ")}]:[])}
          onChanged={()=>{void reloadAfterMutation(uploadGeneration.current);}}/>:null} workpapers={ready} mapping={mapping ?? null}
          selected={selected?.code ?? null} onSelect={(kind,code)=>{setDismissed(requested ?? null);setSelection({kind,code,basis});}}
          onClear={()=>{setDismissed(requested ?? null);setSelection(null);}}/>}
        {indexed && selected && !activeAnchor && <p role="status">La justification de ce compte ne peut pas être ouverte sur cette base. Vérifiez son affectation.</p>}
        {activityEnabled && activeAnchor && matches[0]?.workpaper?.id && <ClosingActivityPanel key={matches[0].workpaper.id} tenant={activeTenant} folder={closingFolderId} object={{kind:"WORKPAPER",id:matches[0].workpaper.id}}/>}
        {conflicts.map(([code, draft]) => {
          const item = ready?.items.find(row => row.anchorCode === code);
          return <section key={code} id={"workpaper-conflict-"+code} tabIndex={-1} className="grid gap-2 rounded border p-3" aria-label={"Conflit de justification · "+code}>
            <p role="status">La version de {item?.anchorLabel ?? code} a changé depuis votre saisie. Votre texte est conservé.</p>
            <p className="whitespace-pre-wrap">Texte local · {draft.noteText}</p>
            <p className="whitespace-pre-wrap">Texte relu · {item?.workpaper?.noteText ?? "Aucune note dans la rubrique courante"}</p>
            {item && ready?.closingFolderStatus !== "ARCHIVED" && isWorkpaperMakerEditable(item) && hasWorkpaperWritableRole(effectiveRoles) &&
              <Button type="button" disabled={workpaperMutationState.kind==="submitting"} onClick={()=>void handleSaveWorkpaper(code,false,noteOrigin(item,ready?.latestImportVersion))}>Enregistrer la justification sur la version relue</Button>}
            <Button type="button" variant="outline" onClick={()=>setWorkpaperDrafts(current=>withoutDraft(current,code))}>Abandonner mon texte local</Button>
          </section>;
        })}
        {original && <OriginalViewer original={original} onClose={()=>setOriginal(null)}/>}
        <WorkpapersSlot
          visibleAnchor={indexed ? activeAnchor : undefined}
          documentDecisionDrafts={documentDecisionDrafts}
          documentDecisionState={documentDecisionState}
          documentDownloadState={documentDownloadState}
          documentUploadDrafts={documentUploadDrafts}
          documentUploadState={documentUploadState}
          effectiveRoles={effectiveRoles}
          mutationState={workpaperMutationState}
          onDocumentDateChange={handleDocumentUploadDateChange}
          onDocumentDecisionChange={handleDocumentDecisionChange}
          onDocumentDecisionCommentChange={handleDocumentDecisionCommentChange}
          onDocumentDecisionSave={handleSaveDocumentDecision}
          onDocumentDownload={handleDocumentDownload}
          onDocumentFileChange={handleDocumentUploadFileChange}
          onDocumentUpload={handleDocumentUpload}
          onDocumentUploadSourceLabelChange={handleDocumentUploadSourceLabelChange}
          onNoteChange={handleWorkpaperNoteChange}
          onSave={handleSaveWorkpaper}
          onStatusChange={handleWorkpaperStatusChange}
          onWorkpaperDecisionChange={handleWorkpaperDecisionChange}
          onWorkpaperDecisionCommentChange={handleWorkpaperDecisionCommentChange}
          onWorkpaperDecisionSave={handleSaveWorkpaperDecision}
          state={workpapersState}
          workpaperDecisionDrafts={workpaperDecisionDrafts}
          workpaperDecisionState={workpaperDecisionState}
          workpaperDrafts={displayedDrafts}
        />
      </div>
    </section>
  );
}
