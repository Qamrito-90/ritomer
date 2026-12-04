import {useCallback,useEffect,useRef,useState} from "react";
import type {ActiveTenant} from "../lib/api/me";
import {readOrSavePreferences,type WorkspacePreferences} from "../lib/api/workspace-preferences";

export function useWorkspacePreferences(tenant:ActiveTenant,enabled:boolean) {
  const [stored,setStored]=useState<WorkspacePreferences|null>(null);
  const [message,setMessage]=useState("");
  const epoch=useRef(0),serial=useRef(Promise.resolve()),latest=useRef<WorkspacePreferences|null>(null);
  useEffect(()=>{
    const current=++epoch.current;latest.current=null;setStored(null);setMessage("");
    if(enabled)void readOrSavePreferences(tenant).then(result=>{
      if(current!==epoch.current)return;
      latest.current=result.value;setStored(result.value);
      if(!result.value)setMessage("Les préférences enregistrées sont indisponibles.");
    });
    return ()=>{epoch.current++;latest.current=null;};
  },[enabled,tenant]);
  const update=useCallback((changes:Partial<Omit<WorkspacePreferences,"revision">>)=>{
    const current=epoch.current;
    serial.current=serial.current.then(async()=>{
      const prior=latest.current;
      if(!enabled || !prior || current!==epoch.current)return;
      const next={...prior,...changes};
      if(next.lastFolder===prior.lastFolder && next.lastStep===prior.lastStep && next.density===prior.density)return;
      const result=await readOrSavePreferences(tenant,next);
      if(current!==epoch.current)return;
      if(result.value && result.value.revision===prior.revision+1) {
        latest.current=result.value;setStored(result.value);setMessage("");return;
      }
      latest.current=null;setStored(null);
      if(result.status===401 || result.status===403){setMessage("Préférences inaccessibles.");return;}
      const fresh=await readOrSavePreferences(tenant);
      if(current!==epoch.current)return;
      latest.current=fresh.value;setStored(fresh.value);setMessage("Les préférences ont été relues après un conflit ou une interruption.");
    });
  },[tenant,enabled]);
  return {stored,update,message};
}

const dirtyEditors=new Set<symbol>();
export function useUnsavedWork(dirty:boolean) {
  useEffect(()=>{
    if(!dirty)return;
    const editor=Symbol();
    dirtyEditors.add(editor);
    const beforeUnload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    window.addEventListener("beforeunload",beforeUnload);
    return ()=>{dirtyEditors.delete(editor);window.removeEventListener("beforeunload",beforeUnload);};
  },[dirty]);
}
export function mayLeaveWorkspace(){return !dirtyEditors.size || window.confirm("Quitter et abandonner les modifications non enregistrées ?");}
