import { test, expect, type Page, type Request } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { MissionView } from "../../src/lib/api/agent-missions";

const TENANT = "036a0000-0000-4000-8000-000000000001";
const FOLDER = "00520000-0000-4000-8000-000000000004";
const LEGACY = "00480000-0000-4000-8000-000000000004";
const OTHER = "00520000-0000-4000-8000-000000000099";
const ROOT = "C:/dev/ritomer/out/ux96-m3-integrated";
const BUNDLE = "C:/dev/ritomer/out/m4-052-local/campaign";
const ORIGIN = "http://127.0.0.1:5173";
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const simulator = createRequire(import.meta.url)(path.join(BUNDLE, "peer.cjs")) as {
  armSimulator(code: string, legacy: boolean): string
};
async function arm(code: string, legacy = false) { simulator.armSimulator(code, legacy); }
function peerCount(trial: string) {
  return readFileSync(path.join(ROOT, "peer-trials.log"), "utf8").split(/\r?\n/).filter(id => id === trial).length;
}
type M = MissionView["mission"];
type Proof = {
  id: string; status: string; actor: string; accountWrites: number; revision: number;
  receipt: NonNullable<M["receipt"]> | null;
  history: { revision: number; action: string }[];
  missionAudit: { action: string; metadata: Record<string, unknown> }[];
  creationAudit: unknown; currentMapping: { id: string; target: string } | null;
};
let seq = 0;
type CampaignOperation = "proof"|"restart"|"upgrade"|"armRollback"|"disarmRollback"|"archive"|"revoke";
async function ctl<Op extends CampaignOperation>(op: Op, id?: string): Promise<Op extends "proof" ? Proof : true> {
  const n = ++seq, req = path.join(ROOT, "control-"+n+".json"), result = path.join(ROOT, "result-"+n+".json");
  writeFileSync(req+".part", JSON.stringify({op, id:id ?? null, seq:n}), {flag:"wx"});
  renameSync(req+".part", req);
  const deadline = Date.now()+120_000;
  while (!existsSync(result)) {
    if (Date.now() > deadline) throw Error("Commande de campagne expirée : "+op);
    await pause(150);
  }
  return JSON.parse(readFileSync(result, "utf8")).value;
}
async function login(page: Page, folder: string, name = "Camille Démo") {
  await page.goto(ORIGIN+"/closing-folders/"+folder, {waitUntil:"domcontentloaded"});
  const actor = page.getByRole("button", {name,exact:true});
  const mapping = page.getByRole("tab",{name:"Mapping",exact:true});
  await expect(actor.or(mapping).first()).toBeVisible({timeout:25_000});
  if (await actor.isVisible()) await actor.click();
  if (name === "Alex Démo") {
    const tenant = page.getByRole("combobox", {name:/^Fiduciaire/});
    await expect(tenant).toBeVisible();
    if (await tenant.inputValue() !== TENANT) {
      await tenant.selectOption(TENANT);
      await page.waitForURL(ORIGIN+"/");
      const folderLink = page.getByRole("table", {name:"liste dossiers"})
        .locator('a[href="/closing-folders/'+folder+'"]');
      await folderLink.click();
      await page.waitForURL(ORIGIN+"/closing-folders/"+folder);
    }
  }
  await expect(mapping).toBeVisible();
}
async function importBalance(page: Page, folder: string) {
  const cases: {accountCode:string;accountLabel:string}[] = JSON.parse(readFileSync(
    "C:/dev/ritomer/evals/mapping/m4-synthetic-cases-v1.json", "utf8")).cases;
  const csv = ["accountCode,accountLabel,debit,credit",...cases.map(c =>
    [c.accountCode,c.accountLabel,c.accountCode==="1000"?"1.00":"0.00",c.accountCode==="2000"?"1.00":"0.00"].join(","))].join("\r\n")+"\r\n";
  const result = await page.evaluate(async ({tenant,folder,csv}) => {
    const {csrf} = await (await fetch("/api/session/bootstrap",{cache:"no-store"})).json();
    const headers = {"X-Tenant-Id":tenant,[csrf.headerName]:csrf.token};
    const endpoint = "/api/closing-folders/"+folder+"/imports/balance";
    const form = () => {
      const f = new FormData();
      f.append("file",new File([csv],"m4-synthetic-accounts.csv",{type:"text/csv"})); f.append("currency","CHF"); return f;
    };
    const preview = await fetch(endpoint+"/preview",{method:"POST",headers,body:form(),redirect:"error"});
    if (preview.status !== 200) return {status:preview.status};
    const report = await preview.json(), data = form();
    data.append("expectedDigest",report.digest); data.append("expectedBase",String(report.baseVersion)); data.append("currencyBinding",report.currencyBinding);
    const confirmed = await fetch(endpoint,{method:"POST",headers,body:data,redirect:"error"});
    return {status:confirmed.status,version:confirmed.ok?(await confirmed.json()).version:null};
  },{tenant:TENANT,folder,csv});
  expect(result).toEqual({status:201,version:2});
}

const CASH = "BS.ASSET.CASH_AND_EQUIVALENTS";
const CLIENTS = "BS.ASSET.TRADE_RECEIVABLES";
const FOURN = "BS.LIABILITY.TRADE_PAYABLES";
const VENTES = "PL.REVENUE.OPERATING_REVENUE";
const ACTOR = "036a0000-0000-4000-8000-000000000002";
const base = (folder: string, code: string) => "/api/closing-folders/"+folder+"/accounts/"+code+"/missions";
const resource = (m: M) => base(m.scope.folderId,m.scope.accountCode)+"/"+m.id;
const manual = "/api/closing-folders/"+FOLDER+"/mappings/manual";
function payload(m: M, action: string, targetCode?: string) {
  return {action, revision:m.revision, proposalId:m.proposal?.id, proposalVersion:m.proposal?.version, ...(targetCode ? {targetCode} : {})};
}
async function api(page: Page, path: string, method = "GET", body?: unknown, tenant = TENANT, withCsrf = true) {
  return page.evaluate(async ({path,method,body,tenant,withCsrf}) => {
    const headers: Record<string,string> = {"X-Tenant-Id":tenant,Accept:"application/json"};
    if (method !== "GET" && withCsrf) {
      const response = await fetch("/api/session/bootstrap",{cache:"no-store",credentials:"same-origin"});
      if (!response.ok) throw Error("Session indisponible.");
      const {csrf} = await response.json(); headers[csrf.headerName]=csrf.token;
    }
    if(body !== undefined) headers["Content-Type"]="application/json";
    const r=await fetch(path,{method,headers,credentials:"same-origin",redirect:"error",cache:"no-store",body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,data:r.ok&&r.status!==204?await r.json() as unknown:null};
  },{path,method,body,tenant,withCsrf});
}
async function view(page:Page,path:string,body?:unknown) {
  const r=await api(page,path,body===undefined?"GET":"POST",body);
  expect(r.status).toBe(200);
  return (r.data as MissionView).mission;
}
async function launch(page:Page,folder:string,code:string) {
  await arm(code,folder===LEGACY);
  return view(page,base(folder,code),{missionId:randomUUID()});
}
const decide=(page:Page,m:M,action:string,target?:string)=>api(page,resource(m)+"/decisions","POST",payload(m,action,target));
function accountCard(page:Page,m:M) {return page.getByRole("article",{name:m.objective,exact:true}).filter({hasText:m.id});}
async function expectMappingViews(page:Page,mapped:0|1) {
  const tab=(name:string)=>page.getByRole("tab",{name,exact:true}).click();
  async function expectMetric(heading:string,label:string) {
    const section=page.getByRole("heading",{name:heading,exact:true}).locator("xpath=ancestor::section[1]");
    const value=section.locator("dt").filter({hasText:label}).locator("xpath=following-sibling::dd[1]");
    await expect(value).toBeVisible();
    await expect(value).toHaveText(String(mapped));
  }
  await tab("Revue");
  await expectMetric("Resume de preparation","comptes mappes");
  await tab("États");
  await expectMetric("Etat et couverture","Lignes mappees");
  await expectMetric("Etat de la previsualisation structuree","Lignes mappees");
  await tab("Justifications");
  await expectMetric("Synthese Justifications / Preuves","Rubriques a documenter");
  await tab("Mapping");
}

async function verifyDecisionRefresh(page:Page,action:"ACCEPT"|"CORRECT",endpoint:string,commit:()=>Promise<void>) {
  await test.step("Actualiser les quatre vues après "+action,async()=>{
    const folderPath="/api/closing-folders/"+FOLDER;
    const documentStart=await page.evaluate(()=>performance.timeOrigin);
    let fullFolderReads=0;
    let submitted=false;
    const laterReads=new Set<Request>();
    const observe=(req:Request)=>{
      const path=new URL(req.url()).pathname;
      if(req.method()==="POST" && path===endpoint)submitted=true;
      if(req.method()==="GET" && path===folderPath)fullFolderReads++;
      if(submitted && req.method()==="GET")laterReads.add(req);
    };
    page.on("request",observe);
    try {
      const paths=["/controls","/financial-summary","/financial-statements/structured","/workpapers"];
      const refreshed=paths.map(path=>page.waitForResponse(r=>laterReads.has(r.request()) && new URL(r.url()).pathname===folderPath+path));
      const [responses]=await Promise.all([Promise.all(refreshed),commit()]);
      // Observe the reads triggered on the account sheet before opening the other tabs.
      for(const response of responses)expect(response.status()).toBe(200);
      const [controls,summary,statements,papers]=await Promise.all(responses.map(r=>r.json()));
      expect(controls.mappingSummary).toMatchObject({total:6,mapped:1,unmapped:5});
      for(const report of [summary,statements])expect(report.coverage).toMatchObject({totalLines:6,mappedLines:1,unmappedLines:5});
      expect(papers.summaryCounts.totalCurrentAnchors).toBe(1);
      await expectMappingViews(page,1);
      expect(fullFolderReads).toBe(0);
      expect(await page.evaluate(()=>performance.timeOrigin)).toBe(documentStart);
    } finally {page.off("request",observe);}
  });
}
async function sheet(page:Page,code:string) {
  await page.getByRole("tab",{name:"Mapping",exact:true}).click();
  await page.getByRole("button",{name:"Ouvrir le compte "+code,exact:true}).click();
  const detail=page.getByRole("complementary",{name:"Détail du compte "+code,exact:true});
  const region=detail.getByRole("region",{name:"Mission pour le compte "+code});
  if(!await region.isVisible()) await detail.getByRole("button",{name:"Assistance pour ce compte"}).click();
  await expect(region).toBeVisible();
  return detail;
}
async function launchUi(page:Page,code:string) {
  const detail=await sheet(page,code);await arm(code);
  const path=base(FOLDER,code);
  const [r]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==="POST"),detail.getByRole("button",{name:"Lancer la mission"}).click()]);
  expect(r.status()).toBe(200);return ((await r.json()) as MissionView).mission;
}
async function recorded(m:M,action:string,target:string|null,before:number) {
  const p=await ctl("proof",m.id);
  expect(p).toMatchObject({id:m.id,tenant:TENANT,folder:FOLDER,account:m.scope.accountCode,actor:ACTOR,status:target?"APPLIED":"REJECTED",revision:m.revision+1,attempts:1,spent:0});
  const rec=p.receipt!;
  expect(rec).toMatchObject({action,actorId:ACTOR,baseRevision:m.revision,proposalId:m.proposal!.id,proposalVersion:m.proposal!.version,fingerprint:m.proposal!.fingerprint,proposedTarget:m.proposal!.targetCode});
  expect(rec.appliedTarget??null).toBe(target);expect(rec.correctedTarget??null).toBe(action==="CORRECT"?target:null);
  expect(p.history).toHaveLength(p.revision);expect(p.history[p.history.length-1]).toMatchObject({revision:p.revision,action,actor:ACTOR,receipt:rec});
  expect(p.missionAudit).toHaveLength(p.revision);
  const audit=p.missionAudit[p.missionAudit.length-1];
  expect(audit).toMatchObject({action:"MISSION_"+action,actor:ACTOR,metadata:{
    revision:String(p.revision),status:p.status,closingFolderId:FOLDER,accountCode:m.scope.accountCode,
    proposal:rec.proposalId,version:rec.proposalVersion,decision:action,baseRevision:m.revision,
    fingerprint:rec.fingerprint,proposedTarget:rec.proposedTarget
  }});
  expect(audit.metadata.correctedTarget??null).toBe(rec.correctedTarget??null);
  expect(audit.metadata.appliedTarget??null).toBe(target);
  expect(audit.metadata.mappingId??null).toBe(rec.mappingId??null);
  expect(p.accountWrites).toBe(before+(target?1:0));
  if(target) {
    expect(rec.mappingId).toMatch(/^[0-9a-f-]{36}$/);expect(p.currentMapping).toEqual({id:rec.mappingId,target});
    expect(p.creationAudit).toEqual([{id:rec.mappingId,actor:ACTOR,target}]);
  } else {expect(rec.mappingId??null).toBeNull();expect(p.currentMapping).toBeNull();expect(p.creationAudit).toBeNull();}
  return p;
}

test("la fiche conserve la décision humaine et vérifie le mapping après reprise", async ({page,browser}) => {
  await login(page,LEGACY);
  const old=await launch(page,LEGACY,"1000");
  expect(old.status).toBe("WAITING"); expect((await decide(page,old,"AGREE")).status).toBe(200);
  const waiting=await launch(page,LEGACY,"1000"); expect(waiting.status).toBe("WAITING");
  await ctl("upgrade"); await login(page,LEGACY);
  expect((await view(page,resource(old))).status).toBe("AGREED");
  const resumed=await view(page,resource(waiting));expect(resumed.revision).toBe(waiting.revision);expect(resumed.status).toBe("WAITING");
  expect((await decide(page,waiting,"ACCEPT")).status).toBe(409);expect((await decide(page,waiting,"AGREE")).status).toBe(200);
  for(const m of [old,waiting]) {
    const p=await ctl("proof",m.id);expect(p.status).toBe("AGREED");expect(p.currentMapping).toBeNull();expect(p.receipt).toBeNull();expect(p.accountWrites).toBe(0);
  }
  await page.goto("/closing-folders/"+FOLDER);
  let saved!: Proof;
  let applied!: M;
  await test.step("Accepter sur la fiche, perdre la réponse après commit et relire", async () => {
    await expectMappingViews(page,0);
    applied=await launchUi(page,"1000");expect(applied.proposal?.targetCode).toBe(CASH);
    const endpoint=resource(applied)+"/decisions",card=accountCard(page,applied);
    const before=(await ctl("proof",applied.id)).accountWrites;
    const detail=page.getByRole("complementary",{name:"Détail du compte 1000"});
    await detail.getByRole("combobox",{name:/^Cible/}).selectOption(CLIENTS);
    let sent=0,serverStatus=0;
    await page.route("**"+endpoint,async route=>{
      sent++;
      const response=await route.fetch({maxRetries:0});serverStatus=response.status();
      await response.dispose();await route.abort("connectionreset");
    });
    await verifyDecisionRefresh(page,"ACCEPT",endpoint,async()=>{
      await card.getByRole("button",{name:"Appliquer la proposition"}).click();
      await expect(card.getByText("Affectation enregistrée à la décision",{exact:true})).toBeVisible();
      await expect(detail.getByRole("combobox",{name:/^Cible/})).toHaveValue(CLIENTS);
    });
    expect(sent).toBe(1);expect(serverStatus).toBe(200);await page.unroute("**"+endpoint);
    saved=await recorded(applied,"ACCEPT",CASH,before);
    await ctl("restart");await login(page,FOLDER);const fresh=await sheet(page,"1000");
    await expect(fresh.getByText("Affectation actuelle",{exact:true}).locator("..")).toContainText(CASH);
    await expect(accountCard(page,applied)).toContainText("rubrique appliquée "+CASH);
    expect(await ctl("proof",applied.id)).toEqual(saved);expect(peerCount(applied.trialId!)).toBe(1);

    // Hold an older GET at its actual response, then edit the same account through UX96.
    await sheet(page,"2000");
    let fetched!: () => void, release!: () => void;
    const oldProjection = new Promise<void>(resolve => { fetched=resolve; });
    const delay = new Promise<void>(resolve => { release=resolve; });
    await page.route("**"+manual,async route => {
      const response=await route.fetch({maxRetries:0});
      fetched();
      await delay;
      await route.fulfill({response}); await response.dispose();
    },{times:1});
    const same=await sheet(page,"1000");
    try {
      await oldProjection;
      await same.getByRole("combobox",{name:/^Cible/}).selectOption(CLIENTS);
      const stored=page.waitForResponse(r=>new URL(r.url()).pathname===manual && r.request().method()==="PUT");
      await same.getByRole("button",{name:"Mettre à jour",exact:true}).click();
      expect((await stored).status()).toBe(200);
      await expect(same.getByText("Affectation actuelle",{exact:true}).locator("..")).toContainText(CLIENTS);
    } finally {release();}
    await expect(page.getByRole("status").filter({hasText:"Suivi indisponible"})).toBeVisible();
    await expect(same.getByText("Affectation actuelle",{exact:true}).locator("..")).toContainText(CLIENTS);
    const changed=await ctl("proof",applied.id);expect(changed.currentMapping).toEqual({id:saved.receipt!.mappingId,target:CLIENTS});expect(changed.receipt).toEqual(saved.receipt);
    expect((await api(page,manual+"?accountCode=1000","DELETE")).status).toBe(204);
    expect((await decide(page,applied,"ACCEPT")).status).toBe(200);
    const removed=await ctl("proof",applied.id);expect(removed.currentMapping).toBeNull();expect(removed.receipt).toEqual(saved.receipt);
    expect(removed.history).toEqual(saved.history);expect(removed.creationAudit).toEqual(saved.creationAudit);expect(removed.accountWrites).toBe(before+3);
    await page.reload();const free=await sheet(page,"1000");
    await expect(free.getByText("Affectation actuelle",{exact:true}).locator("..")).toContainText("Aucune affectation");
    await expect(accountCard(page,applied)).toContainText("rubrique appliquée "+CASH);
  });
  await test.step("Corriger après une perte avant traitement",async()=>{
    await expectMappingViews(page,0);
    const m=await launchUi(page,"1100"),card=accountCard(page,m),endpoint=resource(m)+"/decisions";
    expect(m.proposal).toBeTruthy();expect(m.proposal!.targetCode).not.toBe(CLIENTS);
    const before=await ctl("proof",m.id);let intercepted=0;
    await page.route("**"+endpoint,async route=>{intercepted++;await route.abort("connectionfailed");});
    await card.getByLabel("Rubrique corrigée").selectOption(CLIENTS);
    await card.getByRole("button",{name:"Corriger et appliquer"}).click();
    await expect(page.getByText(/La décision n’est pas confirmée/)).toBeVisible();
    expect(intercepted).toBe(1);expect(await ctl("proof",m.id)).toEqual(before);
    await page.unroute("**"+endpoint);
    await verifyDecisionRefresh(page,"CORRECT",endpoint,async()=>{
      await card.getByRole("button",{name:"Corriger et appliquer"}).click();
      await expect(card.getByText("Affectation enregistrée à la décision",{exact:true})).toBeVisible();
    });
    const corrected=await recorded(m,"CORRECT",CLIENTS,before.accountWrites);
    await page.reload();await sheet(page,"1100");await expect(accountCard(page,m)).toContainText("Cible corrigée appliquée");
    expect((await decide(page,m,"CORRECT",CLIENTS)).status).toBe(200);expect((await decide(page,m,"CORRECT",FOURN)).status).toBe(409);
    expect(await ctl("proof",m.id)).toEqual(corrected);
  });
  await test.step("Rejet et abstentions motivées",async()=>{
    const m=await launchUi(page,"2000");expect(m.proposal?.targetCode).toBe(FOURN);
    const before=(await ctl("proof",m.id)).accountWrites;
    await accountCard(page,m).getByRole("button",{name:"Rejeter la proposition"}).click();
    await expect(accountCard(page,m).getByText("Proposition rejetée",{exact:true}).first()).toBeVisible();
    await recorded(m,"REJECT",null,before);
    for(const [code,reason,visible] of [["1098","AMBIGUOUS_TARGET","plusieurs rubriques possibles"],["1099","INSUFFICIENT_EVIDENCE","preuves insuffisantes"]]){
      const a=await launchUi(page,code);expect(a.status).toBe("ABSTAINED");const row=await ctl("proof",a.id);
      expect(row.history[row.history.length-1].action).toBe("ABSTAINED_"+reason);
      expect(row.currentMapping).toBeNull();expect(row.accountWrites).toBe(0);expect(row.receipt).toBeNull();expect(a.proposal??null).toBeNull();
      await page.reload();await sheet(page,code);await expect(accountCard(page,a)).toContainText("Abstention · "+visible);
      await expect(accountCard(page,a).getByRole("button",{name:"Appliquer la proposition"})).toHaveCount(0);
    }
  });
  await test.step("Rollback entre écritures et envois simultanés",async()=>{
    const m=await launch(page,FOLDER,"3000");expect(m.proposal?.targetCode).toBe(VENTES);
    const before=await ctl("proof",m.id);await ctl("armRollback",m.id);
    try {expect((await decide(page,m,"ACCEPT")).status).toBe(500);expect(await ctl("proof",m.id)).toEqual(before);}
    finally {await ctl("disarmRollback",m.id);}
    const both=await Promise.all([decide(page,m,"ACCEPT"),decide(page,m,"ACCEPT")]);
    expect(both.map(r=>r.status)).toEqual([200,200]);expect(both[0].data).toEqual(both[1].data);
    await recorded(m,"ACCEPT",VENTES,before.accountWrites);expect(peerCount(m.trialId!)).toBe(1);
    expect((await api(page,manual+"?accountCode=3000","DELETE")).status).toBe(204);
    const race=await launch(page,FOLDER,"3000"),baseWrites=(await ctl("proof",race.id)).accountWrites;
    const competing=await Promise.all([decide(page,race,"CORRECT",CASH),decide(page,race,"CORRECT",CLIENTS)]);
    expect(competing.map(r=>r.status).sort()).toEqual([200,409]);
    await recorded(race,"CORRECT",competing[0].status===200?CASH:CLIENTS,baseWrites);
    expect((await api(page,manual+"?accountCode=3000","DELETE")).status).toBe(204);
  });
  await test.step("POST retardé et rejet concurrent",async()=>{
    const m=await launchUi(page,"2000"),before=await ctl("proof",m.id),endpoint=resource(m)+"/decisions";
    const otherTab=await page.context().newPage();await otherTab.goto(ORIGIN+"/closing-folders/"+FOLDER);
    let release!:()=>void,reached!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;}),held=new Promise<void>(resolve=>{reached=resolve;});
    await page.route("**"+endpoint,async route=>{reached();await gate;await route.continue();},{times:1});
    try {
      await accountCard(page,m).getByRole("button",{name:"Appliquer la proposition"}).click();await held;
      expect((await view(otherTab,resource(m))).status).toBe("WAITING");expect((await decide(otherTab,m,"REJECT")).status).toBe(200);
      const refused=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==="POST");
      release();expect((await refused).status()).toBe(409);
      await expect(accountCard(page,m).getByText("Proposition rejetée",{exact:true}).first()).toBeVisible();
      await recorded(m,"REJECT",null,before.accountWrites);expect(peerCount(m.trialId!)).toBe(1);
    }finally{release();await otherTab.close();}
  });
  await test.step("Affectation manuelle concurrente et refus d'une proposition périmée",async()=>{
    const m=await launch(page,FOLDER,"1000"),before=await ctl("proof",m.id);
    for(const wrong of [{...payload(m,"ACCEPT"),proposalVersion:2},{...payload(m,"ACCEPT"),revision:1},{...payload(m,"ACCEPT"),proposalId:randomUUID()},payload(m,"CORRECT",CASH),payload(m,"CORRECT","BS.ASSET")]){
      expect((await api(page,resource(m)+"/decisions","POST",wrong)).status).toBe(409);
    }
    expect(await ctl("proof",m.id)).toEqual(before);
    expect((await api(page,manual,"PUT",{accountCode:"1000",targetCode:CLIENTS})).status).toBe(201);
    expect((await decide(page,m,"ACCEPT")).status).toBe(409);const stale=await ctl("proof",m.id);
    expect(stale.status).toBe("STALE");expect(stale.currentMapping?.target).toBe(CLIENTS);expect(stale.receipt).toBeNull();
    expect(stale.accountWrites).toBe(before.accountWrites+1);expect(stale.history.length).toBe(before.history.length+1);
    expect((await api(page,manual+"?accountCode=1000","DELETE")).status).toBe(204);
  });
  await test.step("Rôle, acteur, tenant, session et CSRF",async()=>{
    const m=await launch(page,FOLDER,"2000"),before=await ctl("proof",m.id),endpoint=resource(m)+"/decisions";
    expect((await api(page,endpoint,"POST",payload(m,"ACCEPT"),TENANT,false)).status).toBe(403);
    expect((await api(page,resource(m),"GET",undefined,OTHER)).status).toBe(403);
    expect((await api(page,base(FOLDER,"1000")+"/"+m.id)).status).toBe(404);
    const anonymous=await browser.newPage();await anonymous.goto(ORIGIN);
    expect((await api(anonymous,resource(m))).status).toBe(401);await anonymous.close();
    for(const [name,denied] of [["Robin Démo",403],["Alex Démo",404]] as const){
      const other=await browser.newPage();
      try{await login(other,FOLDER,name);expect((await api(other,resource(m))).status).toBe(denied);expect((await decide(other,m,"REJECT")).status).toBe(denied);
        if(name==="Alex Démo") expect((await api(other,resource(m),"GET",undefined,OTHER)).status).toBe(404);
      }finally{await other.close();}
    }
    expect(await ctl("proof",m.id)).toEqual(before);expect((await decide(page,m,"REJECT")).status).toBe(200);await recorded(m,"REJECT",null,before.accountWrites);
  });
  await test.step("Échéance et parcours manuel sans nouvelle autorisation de simulation",async()=>{
    const m=await launch(page,FOLDER,"3000"),deadline=Date.parse(m.deadline);
    expect(deadline-Date.now()).toBeLessThanOrEqual(240_000);
    await expect.poll(async()=>(await view(page,resource(m))).status,{intervals:[500,1500,2500],timeout:Math.max(10_000,deadline-Date.now()+15_000)}).toBe("EXPIRED");
    expect((await decide(page,m,"ACCEPT")).status).toBe(409);
    const row=await ctl("proof",m.id);expect(row.currentMapping).toBeNull();expect(row.receipt).toBeNull();
    expect(row.history[row.history.length-1].action).toBe("EXPIRED");expect(peerCount(m.trialId!)).toBe(1);
    const disabled=await view(page,base(FOLDER,"3000"),{missionId:randomUUID()});expect(disabled.status).toBe("UNAVAILABLE");
    const detail=await sheet(page,"3000");await detail.getByRole("combobox",{name:/^Cible/}).selectOption(VENTES);
    await detail.getByRole("button",{name:"Affecter",exact:true}).click();
    await expect(detail.getByText("Affectation actuelle",{exact:true}).locator("..")).toContainText(VENTES);
    expect((await ctl("proof",disabled.id)).currentMapping?.target).toBe(VENTES);
    expect((await api(page,manual+"?accountCode=3000","DELETE")).status).toBe(204);
  });
  await test.step("Réimport, archive et retrait du droit après consultation",async()=>{
    const reimported=await launch(page,FOLDER,"1000"),frozen=await launch(page,FOLDER,"2000");
    const baseRow=await ctl("proof",reimported.id),frozenRow=await ctl("proof",frozen.id);
    await importBalance(page,FOLDER);
    const afterImport=await api(page,manual);expect(afterImport.status).toBe(200);expect(afterImport.data).toMatchObject({latestImportVersion:2});
    expect((await decide(page,reimported,"ACCEPT")).status).toBe(409);const row=await ctl("proof",reimported.id);
    expect(row.status).toBe("STALE");expect(row.history[row.history.length-1].action).toBe("STALE");expect(row.accountWrites).toBe(baseRow.accountWrites);
    await ctl("archive");expect((await api(page,base(FOLDER,"1000"),"POST",{missionId:randomUUID()})).status).toBe(409);
    expect((await decide(page,frozen,"REJECT")).status).toBe(409);expect((await view(page,resource(applied))).receipt).toEqual(saved.receipt);
    expect(await ctl("proof",frozen.id)).toEqual(frozenRow);
    expect((await api(page,manual,"PUT",{accountCode:"1000",targetCode:CASH})).status).toBe(409);
    await ctl("revoke");expect([401,403]).toContain((await api(page,resource(frozen))).status);
    expect(await ctl("proof",frozen.id)).toEqual(frozenRow);
  });
  writeFileSync(path.join(ROOT,"m4-browser-result.json"),JSON.stringify({status:"PASS",controls:seq,accepted:applied.id}),{flag:"wx"});
});
