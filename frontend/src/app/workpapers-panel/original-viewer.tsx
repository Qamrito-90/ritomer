import {useEffect, useId, useRef} from "react";

export const previewableOriginal = (type: string) => ["application/pdf","image/png","image/jpeg","image/webp"].includes(type);
export type OriginalPreview = {url:string; type:string; name:string; opener:HTMLElement|null};
export async function isOriginalPreviewable(type:string, blob:Blob) {
  return previewableOriginal(type) && (type!=="application/pdf" || await blob.slice(0,5).text()==="%PDF-");
}
export function useOriginalUrl(original:OriginalPreview|null) {
  useEffect(()=>original ? ()=>URL.revokeObjectURL(original.url) : undefined,[original]);
}
export function OriginalViewer({original, onClose}:{original:OriginalPreview;onClose:()=>void}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal?.();
  }, [original.url]);
  function close() {
    onClose();
    requestAnimationFrame(()=>{
      if(original.opener?.isConnected && !original.opener.closest("[hidden]") && !original.opener.matches(":disabled")) original.opener.focus();
    });
  }
  return <dialog ref={dialog} aria-labelledby={titleId} onClose={close} className="max-w-[95vw] rounded p-3">
    <h4 id={titleId} className="mb-2 break-words font-semibold">{original.name}</h4>
    {original.type === "application/pdf" ? <object aria-label={original.name} type="application/pdf" data={original.url} className="h-[68vh] w-[80vw]">
        <p>Le lecteur PDF de ce navigateur est indisponible. Vous pouvez télécharger l’original ci-dessous.</p>
      </object> :
      <img alt={original.name} src={original.url} className="max-h-[68vh] max-w-full object-contain"/>}
    <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
      <a className="inline-flex min-h-10 items-center underline" href={original.url} download={original.name}>Télécharger cet original</a>
      <button className="min-h-10 rounded border px-3" type="button" onClick={()=>dialog.current?.close()}>Fermer l’original</button>
    </div>
  </dialog>;
}
