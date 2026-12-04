import { test, expect, type Browser, type Page } from "@playwright/test";
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { appendFileSync, createReadStream, existsSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const repo = "C:/dev/ritomer";
const artifacts = repo + "/out/m3-050-local";
const root = repo + "/out/m3-050-campaign";
const pg = "C:/Program Files/PostgreSQL/17/bin/";
const java = "C:/Program Files/Eclipse Adoptium/jdk-21.0.10.7-hotspot/bin/java.exe";
const windowsPowerShell = "C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe";
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const role = "ritomer_m3_050";
const folder = "00480000-0000-4000-8000-000000000004";
const actor = "036a0000-0000-4000-8000-000000000002";
const hash = "a5c51153a5d22e4d40e16e4809cc25b0979fbd7ca366531f68dc18cc87f1be9a";
const app = artifacts + "/ritomer-m3.jar";
const fixture = artifacts + "/m3-campaign-fixture.jar";
const startupOnly = process.env.RITOMER_M3_MODE === "startup";
const manifestPath = startupOnly ? repo + "/out/m3-050-startup-prep/startup-manifest.json" : artifacts + "/campaign-manifest.json";
const state = root + "/m2";
const sqlFile = repo + "/backend/src/test/resources/missions/agent-missions-proof.sql";

async function sha(file: string) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest("hex");
}
async function verifyManifest() {
  const file = manifestPath;
  expect(await sha(file)).toBe(process.env.RITOMER_M3_CAMPAIGN_SHA256);
  const manifest = JSON.parse(await readFile(file, "utf8"));
  expect(manifest.mode).toBe(startupOnly ? "startup" : "business");
  const entries: { path: string; sha256: string }[] = manifest.files;
  for (const entry of entries) expect(await sha(entry.path), entry.path).toBe(entry.sha256);
  for (const file of [app, fixture, java, windowsPowerShell, ...(startupOnly ? [] : [chrome, sqlFile, repo+"/frontend/vite.config.ts"]), process.execPath, pg+"initdb.exe",pg+"pg_ctl.exe",pg+"psql.exe",pg+"createdb.exe",
    pg+"postgres.exe",repo+"/frontend/e2e/m3/agent-missions.spec.ts",repo+"/frontend/e2e/m3/playwright.config.ts",
    repo+"/frontend/pnpm-lock.yaml",repo+"/frontend/package.json"]) {
    expect(entries.some(e => path.resolve(e.path) === path.resolve(file)), file).toBe(true);
  }
}
async function requirePortFree(port: number) {
  const s = createServer();
  await new Promise<void>((resolve, reject) => s.once("error", reject).listen(port, "127.0.0.1", () => s.close(() => resolve())));
}
function minimalEnvironment(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && /^(path|systemroot|windir|temp|tmp|userprofile|localappdata|appdata|comspec|pathext|systemdrive)$/i.test(key)) result[key] = value;
  }
  return result;
}
type Outcome = "begin" | "end" | "error" | "timeout";
type Trace = (stage: string, outcome: Outcome, details?: Record<string, string | number | null>) => void;
const trace: Trace = (stage, outcome, details) => {
  const line = JSON.stringify({ utc: new Date().toISOString(), stage, outcome, ...details });
  try { appendFileSync(path.join(root, "stages.ndjson"), line + "\n"); }
  catch { console.error("M3 journal unavailable", line); }
};
class Deadline extends Error {}
function bounded<T>(stage: string, ms: number, action: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Deadline(stage + " timed out")), ms);
  });
  return Promise.race([limit, Promise.resolve().then(action)]).finally(() => clearTimeout(timer));
}
async function stage<T>(log: Trace, name: string, ms: number, action: () => Promise<T>) {
  const start = Date.now();
  log(name, "begin", { limitMs: ms });
  try {
    const result = await bounded(name, ms, action);
    log(name, "end", { elapsedMs: Date.now() - start });
    return result;
  } catch (error) {
    log(name, error instanceof Deadline ? "timeout" : "error", { elapsedMs: Date.now() - start });
    throw error;
  }
}
async function until(check: () => boolean | Promise<boolean>, timeout = 30_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await bounded("readiness check", Math.max(1, end - Date.now()), async () => check())) return;
    await delay(Math.min(100, Math.max(1, end - Date.now())));
  }
  throw new Deadline("Campaign checkpoint timed out");
}

// Never copy command lines, SQL, environment, raw stdout or stderr into the journal.
function diagnostic(stderr: string) {
  if (/permission denied|access is denied|acc.s refus/i.test(stderr)) return "access-denied";
  if (/connection refused|connexion refus/i.test(stderr)) return "connection-refused";
  if (/authentication failed|authentification.*.chou/i.test(stderr)) return "authentication-failed";
  if (/address already in use|adresse d.j. utilis/i.test(stderr)) return "address-in-use";
  return stderr ? "stderr-present" : "no-stderr";
}
type CommandOptions = { env?: NodeJS.ProcessEnv; input?: string; output?: boolean; daemon?: boolean; ms?: number; cleanup?: boolean; codes?: number[]; signal?: AbortSignal };
class CampaignProcesses {
  readonly owned = new Map<ChildProcess, string>();
  closing = false;
  constructor(readonly log: Trace, private readonly create = spawn) {}

  open() {
    if (this.closing) throw new Error("Campaign is closing");
  }
  track(p: ChildProcess, name: string) {
    this.owned.set(p, name);
    p.once("exit", (code, signal) => {
      this.owned.delete(p);
      this.log(name + ".process", "end", { pid: p.pid ?? null, code, signal });
    });
    p.on("error", error => {
      if (p.pid === undefined) this.owned.delete(p);
      this.log(name + ".process", "error", { pid: p.pid ?? null, reason: safeCode(error) });
    });
    return p;
  }
  service(name: string, bin: string, args: string[], options: SpawnOptions) {
    this.open();
    this.log(name + ".process", "begin");
    const p = this.track(this.create(bin, args, options), name);
    let bytes = 0, hint = "no-output";
    const count = (b: Buffer) => {
      bytes += b.length;
      const category = diagnostic(b.toString().slice(-4096));
      if (hint === "no-output" || category !== "stderr-present") hint = category === "stderr-present" ? "output-present" : category;
    };
    p.stdout?.on("data", count);
    p.stderr?.on("data", count);
    p.once("exit", () => this.log(name + ".output", "end", { bytes, diagnostic: hint }));
    return p;
  }
  command(name: string, bin: string, args: string[], options: CommandOptions = {}): Promise<string> {
    if (!options.cleanup) this.open();
    options.signal?.throwIfAborted();
    const ms = options.ms ?? 45_000;
    const start = Date.now();
    this.log(name, "begin", { limitMs: ms });
    return new Promise((resolve, reject) => {
      // A daemon must not inherit a runner pipe from its launcher.
      const p = this.track(this.create(bin, args, { cwd: repo, env: options.env ?? minimalEnvironment(),
        stdio: [options.input ? "pipe" : "ignore", options.output ? "pipe" : "ignore", options.daemon ? "ignore" : "pipe"],
        windowsHide: true, shell: false }), name);
      let done = false, outputEnded = !options.output, code: number | null = null, exited = false;
      let bytes = 0, stderrBytes = 0, stderr = "";
      const chunks: Buffer[] = [];
      const abort = () => finish("timeout", "cleanup-budget");
      const timer = setTimeout(() => finish("timeout", "deadline"), ms);
      options.signal?.addEventListener("abort", abort, { once: true });
      function finish(outcome: Outcome, reason: string) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
        p.stdin?.destroy(); p.stdout?.destroy(); p.stderr?.destroy();
        if (!exited && p.pid !== undefined && outcome !== "end") {
          try { p.kill(); } catch { /* Retained in owned for teardown. */ }
        }
        log(name, outcome, { pid: p.pid ?? null, code, elapsedMs: Date.now() - start, reason, bytes, stderrBytes, diagnostic: diagnostic(stderr) });
        if (outcome === "end") resolve(Buffer.concat(chunks).toString("utf8").trim());
        else reject(outcome === "timeout" ? new Deadline(name + " timed out") : new Error(name + " failed (" + reason + ", exit " + code + ")"));
      }
      const log = this.log;
      function complete() {
        if (!exited) return;
        if (code === null || !(options.codes ?? [0]).includes(code)) finish("error", "exit");
        else if (outputEnded) finish("end", "exit");
      }
      p.once("error", e => finish("error", safeCode(e)));
      p.stderr?.on("data", (b: Buffer) => { stderrBytes += b.length; stderr = (stderr + b.toString()).slice(-4096); });
      p.stdout?.on("data", (b: Buffer) => {
        bytes += b.length;
        if (bytes > 1024 * 1024) finish("error", "output-limit");
        else chunks.push(b);
      });
      p.stdout?.once("end", () => { outputEnded = true; complete(); });
      for (const stream of [p.stdin, p.stdout, p.stderr]) stream?.on("error", e => finish("error", safeCode(e)));
      p.once("exit", c => { exited = true; code = c; complete(); });
      p.stdin?.end(options.input);
    });
  }
}
function safeCode(error: Error) {
  const code = (error as NodeJS.ErrnoException).code;
  return code && /^[A-Z0-9_]{1,24}$/.test(code) ? code : "process-error";
}
async function stop(p?: ChildProcess, ms = 3500) {
  if (!p || p.exitCode !== null || p.signalCode !== null || p.pid === undefined) return;
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      p.off("exit", exited); p.off("error", failed);
      if (error) reject(error); else resolve();
    };
    const exited = () => finish();
    const failed = (e: Error) => finish(new Error("Owned stop failed: " + safeCode(e)));
    const timer = setTimeout(() => finish(new Deadline("Owned stop timed out")), ms);
    p.once("exit", exited); p.once("error", failed);
    try { if (!p.kill("SIGKILL")) finish(new Error("Owned process refused stop")); }
    catch { finish(new Error("Owned process stop failed")); }
  });
}
type CleanupAction = { name: string; ms: number; action: (signal: AbortSignal) => Promise<unknown> };
function cleanupOnce(processes: CampaignProcesses, actions: CleanupAction[]) {
  let done: Promise<void> | undefined;
  return () => {
    processes.closing = true;
    return done ??= (async () => {
      const failures: string[] = [];
      for (const task of actions) {
        const controller = new AbortController();
        try { await stage(processes.log, task.name, task.ms, () => task.action(controller.signal)); }
        catch { failures.push(task.name); }
        finally { controller.abort(); }
      }
      if (failures.length) throw new Error("Incomplete cessation: " + failures.join(", "));
    })();
  };
}
let teardown: (() => Promise<void>) | undefined;
test.afterEach(async () => {
  test.setTimeout(55_000);
  try { await teardown?.(); } finally { teardown = undefined; }
});
// pg_ctl stop signals the PID in postmaster.pid. Confirm the live Windows
// process on the stated data directory before letting pg_ctl act on that PID.
function postmasterCheck(pid: string, since: number) {
  if (!/^[1-9]\d{0,9}$/.test(pid) || !Number.isSafeInteger(since)) throw new Error("Invalid postmaster identity");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$p = Get-CimInstance -ClassName Win32_Process -Filter 'ProcessId=" + pid + "'",
    "if ($null -eq $p -or $p.ExecutablePath -ine 'C:\\Program Files\\PostgreSQL\\17\\bin\\postgres.exe') { exit 2 }",
    "$born = ([DateTimeOffset]$p.CreationDate.ToUniversalTime()).ToUnixTimeSeconds()",
    "if ([Math]::Abs($born - " + since + ") -gt 2) { exit 3 }",
    "$line = $p.CommandLine.Replace('\\', '/')",
    "if ($line -notmatch '(?:^|\\s)\"?-D\"?\\s+(?:\"C:/dev/ritomer/out/m3-050-campaign/pgdata\"|C:/dev/ritomer/out/m3-050-campaign/pgdata)(?=\\s|$)') { exit 4 }",
    "'OWNED_POSTMASTER'"
  ].join("\n");
  return ["-NoLogo","-NoProfile","-NonInteractive","-Command",script];
}
function args(mode: string, phase = "normal") {
  return ["-Dloader.path=" + fixture, "-Dloader.main=ch.qamwaq.ritomer.missions.AgentMissionCampaignFixture",
    "-cp", app, "org.springframework.boot.loader.launch.PropertiesLauncher", mode, root, phase];
}

test(startupOnly ? "start and stop the local M3 services" : "four decisions and three interruptions persist on disposable PostgreSQL", async ({ playwright }) => {
  const cluster = root + "/pgdata";
  const password = randomBytes(32).toString("hex");
  const bootstrapPassword = randomBytes(32).toString("hex"); // Both credentials live only for this isolated cluster.
  const pgEnv = { ...minimalEnvironment(), PGPASSWORD: password, PGHOST: "127.0.0.1", PGPORT: "15450", PGUSER: role, PGDATABASE: role, PGCONNECT_TIMEOUT: "3" };
  const env = { ...minimalEnvironment(), SPRING_PROFILES_ACTIVE: "local", SPRING_DATASOURCE_URL: "jdbc:postgresql://127.0.0.1:15450/" + role,
    SPRING_DATASOURCE_USERNAME: role, SPRING_DATASOURCE_PASSWORD: password, RITOMER_MISSIONS_ENABLED: "true",
    RITOMER_AI_MAPPING_LOCAL_INFERENCE_ENABLED: "true", RITOMER_AI_MAPPING_LOCAL_INFERENCE_REAL_ENABLED: "false",
    RITOMER_AI_MAPPING_LOCAL_INFERENCE_STATE_DIRECTORY: state,
    RITOMER_WORKPAPERS_DOCUMENTS_STORAGE_LOCAL_ROOT: root + "/documents" };
  let peer: ChildProcess | undefined, backend: ChildProcess | undefined, vite: ChildProcess | undefined, browser: Browser | undefined;
  let clusterOwned = false, pgStartTime = 0, pgStartConfirmed = false, rootVerified = false;
  const processes = new CampaignProcesses(trace);
  const command = processes.command.bind(processes);
  const bootstrapFile = path.join(root, "bootstrap.pw");
  const ports = startupOnly ? [15450, 8080, 18048] : [15450, 8080, 18048, 5173];
  let pendingBrowser: Promise<Browser> | undefined;
  let clusterOffline = false;
  async function ownDataPath() {
    expect(clusterOwned).toBe(true);
    expect(await realpath(root)).toBe(path.resolve(root));
    expect(await realpath(cluster)).toBe(path.resolve(root, "pgdata"));
  }
  let currentCase: string | undefined;
  const dispose = cleanupOnce(processes, [
    { name: "close.browser", ms: 4000, action: async () => { await (browser ?? await pendingBrowser)?.close(); } },
    { name: "stop.children", ms: 5500, action: async () => {
      const results = await Promise.allSettled([...processes.owned.keys()].map(p => stop(p)));
      if (results.some(r => r.status === "rejected")) throw new Error("Owned child still active");
    } },
    { name: "remove.bootstrap", ms: 1000, action: async () => {
      if (clusterOwned && existsSync(bootstrapFile)) unlinkSync(bootstrapFile);
    } },
    { name: "stop.postgres", ms: 29_000, action: async signal => {
      if (!clusterOwned) return;
      await ownDataPath();
      // A command that still owns the data directory may continue acquiring it.
      if ([...processes.owned.values()].some(s => s === "pg.init" || s === "pg.start")) throw new Error("Bootstrap command still active");
      const pidFile = path.join(cluster, "postmaster.pid");
      if (pgStartTime && !pgStartConfirmed && !existsSync(pidFile)) {
        // An interrupted launcher can have handed off to a postmaster that is still publishing its PID.
        await until(() => existsSync(pidFile), 2300);
      }
      if (existsSync(pidFile)) {
        const identity = await readFile(pidFile, "utf8");
        const [pid, data, since, port] = identity.split(/\r?\n/);
        if (!/^[1-9]\d*$/.test(pid) || path.resolve(data) !== path.resolve(cluster) || port !== "15450" ||
            !pgStartTime || !/^\d+$/.test(since) || Number(since) < Math.floor(pgStartTime / 1000) ||
            Number(since) > Math.floor(Date.now() / 1000)) throw new Error("Cluster identity mismatch");
        const live = await command("pg.owner", windowsPowerShell, postmasterCheck(pid, Number(since)), {
          ms: 6000, output: true, cleanup: true, signal
        });
        expect(live).toBe("OWNED_POSTMASTER");
        expect((await readFile(pidFile, "utf8")).split(/\r?\n/).slice(0,4)).toEqual([pid, data, since, port]);
        await command("pg.stop", pg+"pg_ctl.exe", ["-D",cluster,"-w","-t","12","-m","fast","stop"], {
          ms: 15_000, daemon: true, cleanup: true, signal
        });
      }
      // A status code of 3 means no live server. An incomplete initdb never started postgres.
      if (pgStartTime) await command("pg.offline", pg+"pg_ctl.exe", ["-D",cluster,"status"], { ms: 3000, codes: [3], cleanup: true, signal });
      expect(existsSync(pidFile)).toBe(false);
      await requirePortFree(15450);
      signal.throwIfAborted();
      clusterOffline = true;
    } },
    { name: "remove.pgdata", ms: 7500, action: async signal => {
      if (!clusterOwned) return;
      if (!clusterOffline) throw new Error("Cluster stop unconfirmed");
      await ownDataPath();
      signal.throwIfAborted();
      await rm(cluster,{recursive:true});
      expect(existsSync(cluster)).toBe(false);
    } },
    { name: "check.ports", ms: 2000, action: async () => {
      if (rootVerified) await Promise.all(ports.map(requirePortFree));
    } }
  ]);
  teardown = async () => {
    const status = test.info().status;
    const outcome = status === "timedOut" ? "timeout" : status === "passed" ? "end" : "error";
    if (rootVerified) {
      if (currentCase) trace(currentCase, outcome);
      trace("scenario", outcome);
    }
    await dispose();
  };
  await verifyManifest();
  processes.open();
  expect(path.resolve(process.env.TEMP ?? "")).toBe(path.resolve(root, "temp"));
  expect(await realpath(root)).toBe(path.resolve(repo, "out", "m3-050-campaign"));
  rootVerified = true;
  trace("scenario", "begin");
  await stage(trace, "check.ports-before", 2000, () => Promise.all(ports.map(requirePortFree)));
  const system = path.join(process.env.SystemRoot ?? "C:/Windows","System32");
  const who = await command("owner.sid", path.join(system,"whoami.exe"),["/user","/fo","csv","/nh"], { output: true, ms: 5000 });
  // Read only the SID field of the single CSV record returned by whoami.
  const sid = /^"(?:[^"\r\n]|"")+","(S-1-\d+(?:-\d+){1,15})"$/.exec(who)?.[1];
  if (!sid) throw new Error("Campaign owner SID unavailable");
  await command("owner.acl", path.join(system,"icacls.exe"),[root,"/inheritance:r","/grant:r","*"+sid+":(OI)(CI)F","*S-1-5-18:(OI)(CI)F"], {ms: 5000});
  processes.open();
  mkdirSync(state);
  async function ready(p: ChildProcess, name: string) {
    await stage(trace, name, 49_000, () => until(() => {
      if (!p.pid || p.exitCode !== null || p.signalCode !== null) throw new Error(name + " exited during startup");
      return existsSync(root + "/" + name);
    }, 48_000));
  }
  async function startBackend(phase = "normal") {
    if (backend) await stop(backend);
    if (existsSync(root + "/backend-ready")) await unlink(root + "/backend-ready");
    backend = processes.service("backend." + phase, java, args("backend", phase), { cwd: repo + "/frontend", env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    await ready(backend, "backend-ready");
  }
  async function connect() {
    processes.open();
    if (!browser) {
      pendingBrowser = playwright.chromium.launch({ executablePath: chrome, headless: true, timeout: 12_000, env: minimalEnvironment() });
      browser = await pendingBrowser;
      if (processes.closing) { await bounded("late browser close", 3500, () => browser!.close()); processes.open(); }
    }
    const page = await bounded("open page", 12_000, () => browser!.newPage());
    page.setDefaultTimeout(12_000);
    page.setDefaultNavigationTimeout(20_000);
    await page.goto("http://127.0.0.1:5173/closing-folders/" + folder);
    await page.getByRole("button", { name: "Camille Démo" }).click();
    await page.getByRole("tab", { name: "Mapping", exact: true }).click();
    await page.locator("summary").filter({hasText:/^Assistance$/}).click();
    return page;
  }
  async function arm() {
    processes.open();
    const trialId = randomUUID();
    const date = new Date().toISOString().slice(0,10);
    await writeFile(state + "/authorization.json", JSON.stringify({ trialId, source: "SIMULATOR", purpose: "M3",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(), tariffDate: date, exchangeDate: date, inputTokenCeiling: 8192,
      inputUsdPerMillion: "0.825", outputUsdPerMillion: "4.95", chfPerUsd: "1.0", maxChf: "0.10", requestSha256: hash }));
    return trialId;
  }
  async function begin(page: Page) {
    const [request] = await Promise.all([
      page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/accounts/1000/missions"), {timeout:12_000}),
      page.getByRole("button", { name: "Lancer la mission" }).click()
    ]);
    return request.postDataJSON().missionId as string;
  }
  async function proof(id: string) {
    return JSON.parse(await command("mission.proof", pg+"psql.exe", ["-X","-qAt","-v","ON_ERROR_STOP=1","-v","run="+id,"-f",sqlFile], {env: pgEnv, output: true, ms: 5000}));
  }
  async function verify(id: string, status: string) {
    const row = await proof(id);
    expect(row.status).toBe(status);
    expect(row.mappingCount).toBe(0);
    expect(row.auditCount).toBe(row.events.length);
    expect(row.events.map((e: { revision: number }) => e.revision)).toEqual(row.events.map((_: unknown,i: number) => i+1));
    expect(row.migrations).toEqual(Array.from({ length: 12 }, (_,i) => String(i+1)));
    expect(row.snapshot.reads).toBe(2);
    expect(row.snapshot.attempts).toBe(1);
    await writeFile(root + "/" + id + ".proof.json", JSON.stringify(row, null, 2));
    return row;
  }
  async function readCount(trial: string) {
    const file = root + "/" + trial + ".observed";
    return existsSync(file) ? (await readFile(file, "utf8")).trim().split("\n") : [];
  }
  async function checkFiles(id: string, sent: number, spent: boolean, receipt: boolean) {
    expect(await readCount(id)).toEqual(Array(sent).fill(hash));
    expect(existsSync(state + "/" + id + ".spent")).toBe(spent);
    const file = state + "/" + id + ".receipt.json";
    expect(existsSync(file)).toBe(receipt);
    if (receipt) expect(JSON.parse(await readFile(file,"utf8"))).toMatchObject({trialId:id,source:"SIMULATOR",requestSha256:hash});
  }
  processes.open();
  mkdirSync(cluster);
  clusterOwned = true;
  writeFileSync(bootstrapFile,bootstrapPassword+"\n",{flag:"wx"});
  try {
    await command("pg.init", pg+"initdb.exe", ["-D",cluster,"-U","m3_bootstrap","-A","scram-sha-256","--pwfile="+bootstrapFile,"-E","UTF8"]);
  } finally { if (existsSync(bootstrapFile)) unlinkSync(bootstrapFile); }
  processes.open();
  pgStartTime = Date.now();
  await command("pg.start", pg+"pg_ctl.exe", ["-D",cluster,"-l",root+"/postgres.log","-o","-h 127.0.0.1 -p 15450 -c log_statement=none -c log_min_error_statement=panic","-w","-t","30","start"], {daemon:true,ms:35_000});
  pgStartConfirmed = true;
  const bootstrapEnv = { ...pgEnv, PGUSER:"m3_bootstrap", PGPASSWORD:bootstrapPassword, PGDATABASE:"postgres" };
  await command("pg.role", pg+"psql.exe", ["-X","-q","-v","ON_ERROR_STOP=1"], {env:bootstrapEnv,ms:8000,
    input: `CREATE ROLE ritomer_m3_050 LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${password}';\n`});
  await command("pg.database", pg+"createdb.exe", ["--maintenance-db=postgres","--owner="+role,role], {env:bootstrapEnv,ms:10_000});
  await stage(trace, "pg.identity", 6000, async () => {
    const identity = await command("pg.identity.query", pg+"psql.exe", ["-X","-qAt","-v","ON_ERROR_STOP=1","-c",
      "select current_user || '/' || current_database() || '/' || inet_server_port()"], {env:pgEnv,output:true,ms:5000});
    expect(identity).toBe(role + "/" + role + "/15450");
  });
  peer = processes.service("peer", java, args("peer"), {cwd:repo+"/frontend",env:minimalEnvironment(),windowsHide:true,stdio:["ignore","pipe","pipe"]});
  await ready(peer,"peer-ready");
  await command("seed.m2-bank", java,args("seed"),{env:{...env,RITOMER_DEMO_SEED_ENABLED:"true",RITOMER_DEMO_SEED_VARIANT:"m2-bank"},ms:48_000});
  await startBackend();
  if (startupOnly) return;
  await test.step("Qualification des missions dans la carte", async () => {
    vite = processes.service("vite", process.execPath, [repo + "/frontend/node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5173", "--strictPort"], {
      cwd: repo + "/frontend", env: {...minimalEnvironment(), NO_COLOR:"1", VITE_RITOMER_AGENT_MISSIONS:"true"},
      windowsHide: true, stdio: ["ignore", "pipe", "ignore"], shell: false
    });
    let startup = "";
    vite.stdout!.on("data", chunk => { startup = (startup + chunk.toString("utf8")).slice(-4096); });
    await until(async () => {
      if (vite!.exitCode !== null || vite!.signalCode !== null) throw new Error("Owned Vite exited during startup");
      if (!startup.includes("http://127.0.0.1:5173/")) return false;
      try { return (await fetch("http://127.0.0.1:5173/", {signal: AbortSignal.timeout(1500)})).ok; } catch { return false; }
    });
    let page=await connect();
    for (const [status, button, label] of [
      ["REJECTED","Rejeter la proposition","Proposition rejetée"],["CANCELLED","Annuler la mission","Mission annulée"],
      ["EXPIRED","","Délai de mission dépassé"],["AGREED","Enregistrer mon accord sans affecter le compte","Accord enregistré sans affectation"]]) {
      currentCase = "decision." + status;
      trace(currentCase, "begin");
      const trial=await arm(), id=await begin(page);
      await expect(page.getByText("En attente de votre décision", {exact:true})).toBeVisible();
      const waiting=await proof(id);
      if(status==="EXPIRED") {
        await bounded("close browser", 4000, () => browser!.close()); browser=undefined; pendingBrowser=undefined;
        await until(async () => (await proof(id)).status==="EXPIRED",135_000);
        page=await connect();
      } else {
        if(status==="AGREED") {
          await startBackend();
          await bounded("close page", 4000, () => page.close()); page=await connect();
          expect((await proof(id)).snapshot).toEqual(waiting.snapshot);
        }
        await page.getByRole("button",{name:button,exact:true}).click();
        await expect(page.getByText(label,{exact:true}).first()).toBeVisible();
      }
      await page.reload();
      await page.getByRole("tab",{name:"Mapping",exact:true}).click();
      await page.locator("summary").filter({hasText:/^Assistance$/}).click();
      const card=page.getByRole("article",{name:"Préparer une proposition pour le compte 1000",exact:true}).filter({hasText:id});
      await expect(card.getByText(label,{exact:true}).first()).toBeVisible();
      await card.getByText("Suivre la mission").click();
      const table = page.getByRole("table",{name:"Table de revue du mapping manuel"});
      await expect(table.getByRole("row").filter({hasText:"1000"}).getByText("Aucune affectation",{exact:true})).toBeVisible();
      const final=await verify(id,status);
      expect(final.events.at(-1)).toMatchObject({action:status,author:status==="EXPIRED" ? null : actor});
      expect(final.snapshot.trialId).toBe(trial);
      expect(final.snapshot.proposal).toEqual(waiting.snapshot.proposal);
      if(status==="AGREED") {
        expect(final.events.at(-1)).toMatchObject({author:actor,proposal:waiting.snapshot.proposal.id,version:1});
        await expect(card.getByText("Proposition " + waiting.snapshot.proposal.id + " · version " + waiting.snapshot.proposal.version, {exact:true})).toBeVisible();
        const agreement = card.getByRole("listitem").filter({hasText:"Accord sans affectation"});
        await expect(agreement).toHaveCount(1);
        await expect(agreement).toContainText("Comptable " + actor);
      }
      await checkFiles(trial,1,true,true);
      trace(currentCase, "end"); currentCase = undefined;
    }
    for (const phase of ["before-consume","after-consume","after-receipt"]) {
      currentCase = "cut." + phase;
      trace(currentCase, "begin");
      await startBackend(phase);
      await bounded("close page", 4000, () => page.close()); page=await connect();
      const trial=await arm();
      if(phase==="after-consume") await writeFile(root+"/"+trial+".hold","");
      const id=await begin(page);
      const boundary = phase==="after-consume" ? "observed" : phase;
      await until(() => existsSync(root+"/"+trial+"."+boundary),15_000);
      expect((await proof(id)).snapshot).toMatchObject({status:"RUNNING",trialId:trial,requestSha256:hash});
      const sent=phase==="before-consume" ? 0 : 1;
      await checkFiles(trial,sent,sent===1,phase==="after-receipt");
      await stop(backend); backend=undefined;
      if(phase==="after-consume") await unlink(root+"/"+trial+".hold");
      await startBackend(); await bounded("close page", 4000, () => page.close()); page=await connect();
      const status=sent===0 ? "INTERRUPTED" : "UNKNOWN_RESULT";
      const recovered=await verify(id,status);
      expect(recovered.snapshot.proposal ?? null).toBeNull();
      const cause = phase === "before-consume" ? "INTERRUPTED_BEFORE_CONSUMPTION" :
        phase === "after-consume" ? "CONSUMED_NO_RECEIPT" : "RECEIPT_WITHOUT_DURABLE_RESULT";
      expect(recovered.events.at(-1)).toMatchObject({ action: cause, author: null });
      await startBackend(); await bounded("close page", 4000, () => page.close()); page=await connect();
      expect(await proof(id)).toEqual(recovered);
      await checkFiles(trial,sent,sent===1,phase==="after-receipt");
      const article = page.getByRole("article",{name:"Préparer une proposition pour le compte 1000",exact:true}).filter({hasText:id});
      await expect(article.getByText(sent===0 ? "Étape interrompue" : "Inférence interrompue — résultat inconnu",{exact:true})).toBeVisible();
      trace(currentCase, "end"); currentCase = undefined;
    }
  });
});
