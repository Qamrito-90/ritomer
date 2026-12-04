import {OriginalViewer, previewableOriginal, isOriginalPreviewable, useOriginalUrl, type OriginalPreview} from "./workpapers-panel/original-viewer";
import {useUnsavedWork} from "./dossier-view-preferences";
import {ClosingActivityPanel} from "./closing-activity-panel";
import {useEffect,useRef,useState} from "react";
import {getLibrary,libraryMutation,type LibrarySeries,type DocumentEdit} from "../lib/api/document-library";
import {downloadWorkpaperDocument} from "../lib/api/workpapers";
import {captureSessionGuard} from "../lib/api/http";
import {triggerDocumentDownload} from "./workpapers-panel/download";
import type {ActiveTenant} from "../lib/api/me";

type Destination={id:string;anchor:string;label:string;accounts:string};
export function DocumentLibraryPanel({tenant,folder,writable,activityEnabled,destinations,suggestedAnchor,onChanged}:{tenant:ActiveTenant;folder:string;writable:boolean;
  destinations:Destination[];activityEnabled?:boolean;suggestedAnchor?:string|null;onChanged:()=>void}) {
  const [items,setItems]=useState<LibrarySeries[]|null>(null),[selected,select]=useState(""),[query,search]=useState(""),[filter,setFilter]=useState("active");
  const [reload,refresh]=useState(0),[error,setError]=useState(""),[busy,setBusy]=useState(false),[reports,setReports]=useState<string[]>([]);
  const [files,setFiles]=useState<File[]>([]),[source,setSource]=useState(""),[date,setDate]=useState(""),[destination,setDestination]=useState("");
  const [from,setFrom]=useState(""),[media,setMedia]=useState(""),[verification,verify]=useState("");
  const [reason,setReason]=useState(""),[action,setAction]=useState<DocumentEdit["action"]>("LINK"),[replace,setReplace]=useState(false);
  const [confirmArchive,setConfirmArchive]=useState(false),[allowDuplicate,allow]=useState(false);
  const [duplicates,setDuplicates]=useState<{file:File;series:string;version:number}[]>([]);
  const [editDestination, setEditDestination] = useState("");
  const [replacementReason, setReplacementReason] = useState("");
  const [anchorFilter, filterAnchor] = useState("");
  const [original, setOriginal] = useState<OriginalPreview|null>(null);
  useOriginalUrl(original);
  const selectionGeneration = useRef(0);
  const dirty = !!(files.length || reason.trim() || editDestination || replacementReason.trim() || (replace && destination));
  useUnsavedWork(dirty);
  const intentKeys=useRef(new Map<File,{signature:string;command:string}>());
  const epoch=useRef(0),inFlight=useRef(false),input=useRef<HTMLInputElement>(null);
  useEffect(()=>()=>{epoch.current++;},[]);
  useEffect(()=>{let active=true;
    void getLibrary(tenant,folder).then(({rows,status})=>{
      if(!active)return;
      setItems(rows);
      if(rows)return;
      select("");setDuplicates([]);setOriginal(null);selectionGeneration.current++;
      if([401,403,404].includes(status)){setFiles([]);setReports([]);setDestination("");}
      setError(status===401?"Votre session a expiré.":status===403?"Accès à la bibliothèque refusé.":status===404?"Bibliothèque introuvable ou inaccessible.":"Lecture de la bibliothèque interrompue.");
    });
    return ()=>{active=false;};},[folder,tenant,reload]);
  const suggestion=destinations.find(d=>d.anchor===suggestedAnchor);
  const current=items?.find(i=>i.id===selected),permitted=writable && !busy && !!items;
  const visible=items?.filter(i=>(filter==="archived"?i.archived:!i.archived) && (filter!=="free" || !i.links.length) && (!anchorFilter || i.links.some(link=>link.anchorCode===anchorFilter)) && (!media || i.versions[0].mediaType===media) && (!verification || i.versions[0].verification===verification) &&
    [i.versions[0].name,i.versions[0].source,i.versions[0].date,...i.links.map(l=>[l.anchorCode,destinations.find(d=>d.id===l.workpaperId)?.accounts].join(" "))].join(" ").toLocaleLowerCase("fr").includes(query.trim().toLocaleLowerCase("fr")));
  function selectSeries(id:string){if(id===selected || busy || (dirty && !window.confirm("Abandonner la modification de pièce en cours ?")))return;selectionGeneration.current++;setOriginal(null);setEditDestination("");setReplacementReason("");select(id);setFrom("");setDestination("");setReason("");setReplace(false);setConfirmArchive(false);setAction("LINK");setFiles([]);setDuplicates([]);allow(false);if(input.current)input.current.value="";}
  async function download(v:LibrarySeries["versions"][number],preview=false, opener?:HTMLElement) {
    const guard=captureSessionGuard(),n=epoch.current, selection=selectionGeneration.current;
    const r=await downloadWorkpaperDocument(folder,tenant,{documentId:v.id});
    if(epoch.current!==n || selection!==selectionGeneration.current || !guard())return;
    if (r.kind === "success" && r.blob.size === v.bytes) {
      if (preview && r.contentType?.split(";")[0].trim().toLowerCase() === v.mediaType && await isOriginalPreviewable(v.mediaType,r.blob)) {
        if(epoch.current!==n || selection!==selectionGeneration.current || !guard())return;
        setOriginal({url:URL.createObjectURL(new Blob([r.blob],{type:v.mediaType})),type:v.mediaType,name:v.name,opener:opener??null});
      } else if(epoch.current===n && selection===selectionGeneration.current && guard()) triggerDocumentDownload(r.blob,r.contentType,v.name);
    }
    else setError("Téléchargement indisponible pour cette version.");
  }
  async function upload() {
    if(!permitted || !items || !files.length || !source.trim() || inFlight.current || (replace && (!current || current.archived || files.length!==1 || !replacementReason.trim())))return;
    const n=epoch.current;inFlight.current=true;setBusy(true);setReports([]);setError("");
    let changed=false;const results:string[]=[],pendingFiles:File[]=[];
    try {
      for(const file of files) {
        if(epoch.current!==n)return;
        setReports([...results,file.name+" · transfert et enregistrement en cours",...files.slice(results.length+1).map(next=>next.name+" · en attente")]);
        if(!file.size || file.size>25*1024*1024){results.push(file.name+" · taille refusée");continue;}
        const form=new FormData();form.append("file",file);const signature=JSON.stringify([source.trim(),date,replace?current?.id:null,replace?current?.revision:0,replace?replacementReason.trim():"",replace?null:destination,allowDuplicate]);
        const prior=intentKeys.current.get(file);
        const command=prior?.signature===signature?prior.command:crypto.randomUUID();
        intentKeys.current.set(file,{signature,command});form.append("commandId",command);form.append("source",source.trim());
        if(date)form.append("date",date);
        form.append("allowDuplicate",String(allowDuplicate));
        if(replace && current){form.append("seriesId",current.id);form.append("expectedRevision",String(current.revision));form.append("reason",replacementReason.trim());}
        else if(destination)form.append("destination",destination);
        const response=await libraryMutation(tenant,folder,form);
        if(epoch.current!==n)return;
        if(response.result){changed=true;intentKeys.current.delete(file);results.push(file.name+" · déposée");}
        else if(response.status===409){
          const bytes=await crypto.subtle?.digest("SHA-256",await file.arrayBuffer());
          if(epoch.current!==n)return;
          const hash=bytes?Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join(""):"";
          const {rows:fresh}=await getLibrary(tenant,folder);
          if(epoch.current!==n)return;
          const matches=fresh?.flatMap(s=>s.archived?[]:s.versions.filter(v=>v.hash===hash).map(v=>({file,series:s.id,version:v.number})))??[];
          setDuplicates(old=>[...old.filter(d=>d.file!==file),...matches]);
          pendingFiles.push(file);results.push(file.name+" · contenu déjà présent ou version modifiée. Consultez les originaux avant de reprendre.");}
        else {pendingFiles.push(file);results.push(file.name+(response.status===400 || response.status===413?" · dépôt refusé":" · résultat non confirmé. Vérifiez le dossier."));if(![400,413].includes(response.status))break;}
        setReports([...results]);
      }
      if(epoch.current!==n)return;
      while(results.length<files.length){const file=files[results.length];pendingFiles.push(file);results.push(file.name+" · non envoyée");}
      setReports(results);setFiles(pendingFiles);if(input.current)input.current.value="";if(!pendingFiles.length){setReplacementReason("");setDestination("");allow(false);if(input.current)input.current.value="";}
      if(changed)onChanged();refresh(x=>x+1);
    }finally{if(epoch.current===n){setBusy(false);inFlight.current=false;}}
  }
  async function change() {
    if(!permitted || !current || current.archived || !reason.trim() || inFlight.current || (action==="MOVE" && !from) || (action==="ARCHIVE"?!confirmArchive:!editDestination))return;
    const n=epoch.current;setBusy(true);inFlight.current=true;
    try {
      const r=await libraryMutation(tenant,folder,{commandId:crypto.randomUUID(),expectedRevision:current.revision,action,
        workpaperId:action==="ARCHIVE"?null:editDestination,...(action==="MOVE"?{fromWorkpaperId:from}:{}),reason:reason.trim()},current.id);
      if(epoch.current!==n)return;
      setError(r.result?"Modification enregistrée.":"Modification non confirmée. Vérifiez les rattachements.");if(r.result){setReason("");setEditDestination("");setFrom("");setConfirmArchive(false);}
      refresh(v=>v+1);if(r.result)onChanged();
    }finally{if(epoch.current===n){setBusy(false);inFlight.current=false;}}
  }
  const destinationsForEdit=action==="UNLINK"?(current?.links??[]).map(l=>({id:l.workpaperId,label:l.anchorCode})):
    destinations.filter(d=>!current?.links.some(l=>l.workpaperId===d.id));
  return <section className="grid min-w-0 gap-3 rounded border p-3" aria-label="Bibliothèque des pièces"><h4>Bibliothèque des pièces</h4>
    <label>Rechercher une pièce<input type="search" value={query} onChange={e=>search(e.target.value)} placeholder="Nom, origine, date ou rubrique"/></label>
    <label>Afficher<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="active">Toutes les pièces actives</option><option value="free">À classer</option><option value="archived">Archivées</option></select></label>
    <div className="flex flex-wrap gap-3"><label>Type<select value={media} onChange={e=>setMedia(e.target.value)}><option value="">Tous les types</option>
      {Array.from(new Set(items?.map(i=>i.versions[0].mediaType)??[])).map(m=><option key={m}>{m}</option>)}</select></label>
      <label>Rattachement<select value={anchorFilter} onChange={e=>filterAnchor(e.target.value)}><option value="">Toutes les rubriques</option>
        {Array.from(new Set(items?.flatMap(i=>i.links.map(link=>link.anchorCode))??[])).sort().map(anchor=><option key={anchor}>{anchor}</option>)}</select></label>
      <label>Vérification<select value={verification} onChange={e=>verify(e.target.value)}><option value="">Tous les statuts</option><option value="UNVERIFIED">À vérifier</option><option value="VERIFIED">Vérifiée</option><option value="REJECTED">Rejetée</option></select></label>
      {(query || media || verification || anchorFilter || filter!=="active") && <button type="button" onClick={()=>{search("");setMedia("");verify("");filterAnchor("");setFilter("active");}}>Effacer les critères</button>}</div>
    {visible && (visible.length?<div className="overflow-x-auto"><table className="workspace-table"><caption className="sr-only">Toutes les pièces</caption><thead><tr><th>Pièce et rattachements</th><th>Type</th><th>Date de pièce</th><th>Vérification</th></tr></thead><tbody>{visible.map(i=><tr key={i.id}><td><button type="button" aria-pressed={i.id===selected} onClick={()=>selectSeries(i.id)}>
      {i.versions[0].name} · v{i.versions[0].number} · {i.links.length?i.links.map(l=>l.anchorCode).join(", "):"À classer"}</button></td><td>{i.versions[0].mediaType}</td><td>{i.versions[0].date??"Non renseignée"}</td><td>{{UNVERIFIED:"À vérifier",VERIFIED:"Vérifiée",REJECTED:"Rejetée"}[i.versions[0].verification]}</td></tr>)}</tbody></table></div>:<p>{items?.length?"Aucune pièce dans cette sélection.":"Aucune pièce déposée dans ce dossier."}</p>)}
    {current && <article>{activityEnabled && <ClosingActivityPanel key={current.id} tenant={tenant} folder={folder} object={{kind:"DOCUMENT_SERIES",id:current.id}}/>}<h5>{current.versions[0].name}</h5><p>{current.archived?"Archivée":current.links.map(l=>l.anchorCode).join(", ")||"À classer"}</p>
      <ul>{current.versions.map(v=><li key={v.id}><button type="button" onClick={()=>void download(v)}>Télécharger v{v.number} · {v.name}</button>
        {previewableOriginal(v.mediaType) && <button type="button" onClick={event=>void download(v,true,event.currentTarget)}>Consulter v{v.number} · {v.name}</button>}
        {" · "+v.source+" · "+(v.date??"Date non renseignée")+" · "+v.verification} · {v.bytes} octets</li>)}</ul>
      {permitted && !current.archived && <fieldset className="grid gap-2"><label>Modification<select value={action} onChange={e=>{setAction(e.target.value as DocumentEdit["action"]);setEditDestination("");setConfirmArchive(false);}}>
        <option value="LINK">Rattacher à une justification</option><option value="MOVE">Déplacer un rattachement</option><option value="UNLINK">Retirer un rattachement</option><option value="ARCHIVE">Archiver l’original</option></select></label>
        {action==="MOVE" && <label>Rattachement à déplacer<select value={from} onChange={e=>setFrom(e.target.value)}><option value="">Choisir le rattachement de départ</option>
          {current.links.map(l=><option key={l.workpaperId} value={l.workpaperId}>{l.anchorCode}</option>)}</select></label>}
        {action!=="ARCHIVE"?<label>Justification concernée<select value={editDestination} onChange={e=>setEditDestination(e.target.value)}><option value="">Choisir</option>
          {destinationsForEdit.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>:<label><input type="checkbox" checked={confirmArchive} onChange={e=>setConfirmArchive(e.target.checked)}/>Retirer cet original des justifications actives</label>}
        {action!=="ARCHIVE" && editDestination && <p>Avant · {current.links.map(l=>l.anchorCode).join(", ")||"À classer"}<br/>Après · {[
          ...current.links.filter(l=>l.workpaperId!==(action==="MOVE"?from:action==="UNLINK"?editDestination:"")).map(l=>l.anchorCode),
          ...(action!=="UNLINK"?[destinations.find(d=>d.id===editDestination)?.anchor]:[])].filter(Boolean).join(", ")||"À classer"}</p>}
        <label>Motif du changement<input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <button type="button" disabled={!reason.trim() || (action==="MOVE" && !from) || (action==="ARCHIVE"?!confirmArchive:!editDestination)} onClick={()=>void change()}>Confirmer la modification</button></fieldset>}
      <button type="button" onClick={()=>selectSeries("")}>Fermer le détail</button></article>}
    {writable && items && <details><summary>Déposer des pièces</summary><fieldset disabled={busy} className="grid gap-2">
      {current && !current.archived && <label><input type="checkbox" checked={replace} onChange={e=>{setReplace(e.target.checked);setFiles([]);if(input.current)input.current.value="";}}/>Créer une nouvelle version de {current.versions[0].name}</label>}
      <div className="rounded border border-dashed p-3" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(permitted){setFiles(Array.from(e.dataTransfer.files));setReports([]);}}}><label>Fichiers à déposer<input type="file" ref={input} accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.csv,.xls,.xlsx" multiple={!replace} onChange={e=>{setFiles(Array.from(e.target.files??[]));setReports([]);}}/></label><p>Glissez les pièces ici ou choisissez les fichiers. PDF, JPEG, PNG, TIFF, CSV et Excel. Maximum 25 Mio par fichier.</p></div>
      {files.length>0 && <p>Fichiers en attente · {files.map(f=>f.name).join(", ")}</p>}
      <label>Origine<input value={source} maxLength={250} onChange={e=>setSource(e.target.value)}/></label><label>Date des pièces<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
      {!replace && suggestion && !destination && <button type="button" onClick={()=>setDestination(suggestion.id)}>Rattacher à {suggestion.label} · justification ouverte</button>}
      {!replace && <label>Destination du dépôt<select value={destination} onChange={e=>setDestination(e.target.value)}><option value="">À classer</option>
        {destinations.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>}
      {replace && <label>Motif de la nouvelle version<input value={replacementReason} maxLength={500} onChange={e=>setReplacementReason(e.target.value)}/></label>}
      <label><input type="checkbox" checked={allowDuplicate} onChange={e=>allow(e.target.checked)}/>Conserver une copie même si son contenu existe déjà</label>
      <button type="button" disabled={!files.length || !source.trim() || (replace && (files.length!==1 || !replacementReason.trim()))} onClick={()=>void upload()}>{files.some(file=>intentKeys.current.has(file))?"Reprendre les fichiers en attente":"Confirmer le dépôt"}</button></fieldset></details>}
    {duplicates.map(d=><button type="button" key={d.series+"/"+d.version+"/"+d.file.name} onClick={()=>selectSeries(d.series)}>Consulter l’original identique à {d.file.name} · version {d.version}</button>)}
    {original && <OriginalViewer original={original} onClose={()=>setOriginal(null)} />}
    {error && <p role="status">{error} <button type="button" disabled={busy} onClick={()=>{setError("");refresh(n=>n+1);}}>Relire la bibliothèque</button></p>}{reports.length>0 && <ul aria-label="Résultats par fichier">{reports.map((r,i)=><li key={i}>{r}</li>)}</ul>}</section>;
}
