import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {readPortfolio,type PortfolioSummary} from "../lib/api/closing-portfolio";
import type {ActiveTenant} from "../lib/api/me";

export function usePortfolioDetails(tenant:ActiveTenant|undefined,ids:string) {
  const [details,setDetails]=useState<PortfolioSummary[]|null>(null);
  useEffect(()=>{
    let current=true;setDetails(null);
    if(tenant && ids)void (async()=>{
      const folders=ids.split(","), values:PortfolioSummary[]=[];
      for(let start=0;start<folders.length;start+=25){
        const result=await readPortfolio(tenant,folders.slice(start,start+25));
        if(!current || !result)return;
        values.push(...result);
      }
      if(current)setDetails(values);
    })();
    return ()=>{current=false;};
  },[tenant,ids]);
  return details;
}
export function PortfolioCells({entry}:{entry?:PortfolioSummary}) {
  if(!entry)return <><td>Indisponible</td><td>Indisponible</td><td>Indisponible</td><td>—</td></>;
  const action=entry.nextAction;
  return <><td>{entry.latestActivityAt?new Date(entry.latestActivityAt).toLocaleString("fr-CH"):"Aucune activité enregistrée"}</td>
    <td>{entry.blockerCount}</td><td>{action?<Link to={"/closing-folders/"+entry.folder.id+(action==="IMPORT_BALANCE"?"#import-balance":"#mapping")}>
      {action==="IMPORT_BALANCE"?"Importer la balance":"Compléter les affectations"}</Link>:"Aucune action proposée"}</td><td><details><summary aria-label={"Options pour "+entry.folder.name}>Options</summary><Link to={"/closing-folders/"+entry.folder.id+"#previews"}>Consulter les états</Link><br/><Link to={"/closing-folders/"+entry.folder.id+"#controls"}>Consulter la revue</Link></details></td></>;
}
