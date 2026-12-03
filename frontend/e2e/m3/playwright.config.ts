import { defineConfig } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const mode = process.env.RITOMER_M3_MODE ?? "business";
if (mode !== "startup" && mode !== "business") throw new Error("Unknown M3 campaign mode");
const startupOnly = mode === "startup";
const output = path.resolve("C:/dev/ritomer/out");
const root = path.join(output, "m3-050-campaign");
const temp = path.join(root, "temp");

// Identify the fork by its installed entry script and IPC channel. Shell variables do not identify a worker.
const frontendRequire = createRequire("C:/dev/ritomer/frontend/package.json");
const testRequire = createRequire(frontendRequire.resolve("@playwright/test/package.json"));
const playwright = path.dirname(testRequire.resolve("playwright/package.json"));
const childEntries = ["lib/worker/workerProcessEntry.js", "lib/loader/loaderProcessEntry.js"]
  .map(file => path.resolve(playwright, file));
const isRunnerChild = typeof process.send === "function" && childEntries.includes(path.resolve(process.argv[1] ?? ""));
if (!isRunnerChild && process.env.TEST_WORKER_INDEX !== undefined) throw new Error("Inherited Playwright worker index");

// Playwright clears outputDir before entering the test. Reserve its parent exclusively first.
if (!isRunnerChild && !process.argv.includes("--list")) {
  const manifest = readFileSync(path.join(output, startupOnly ? "m3-050-startup-prep/startup-manifest.json" : "m3-050-local/campaign-manifest.json"));
  if (createHash("sha256").update(manifest).digest("hex") !== process.env.RITOMER_M3_CAMPAIGN_SHA256 ||
      JSON.parse(manifest.toString("utf8")).mode !== mode || realpathSync(output) !== output) throw new Error("Campaign binding refused");
  for (const name of [".env", ".env.local", ".env.development", ".env.development.local"]) {
    if (existsSync(path.join("C:/dev/ritomer/frontend", name))) throw new Error("Unbound Vite environment");
  }
  mkdirSync(root);
  mkdirSync(temp);
  process.env.TEMP = temp;
  process.env.TMP = temp;
}

export default defineConfig({
  testDir: ".", testMatch: "agent-missions.spec.ts", workers: 1, retries: 0, timeout: startupOnly ? 225_000 : 895_000, globalTimeout: startupOnly ? 300_000 : 960_000,
  outputDir: path.join(root, "playwright-results"), reporter: [["list"]],
  use: { browserName: "chromium", headless: true, baseURL: "http://127.0.0.1:5173",
    launchOptions: { executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" },
    screenshot: "off", video: "off", trace: "off", actionTimeout: 12_000, navigationTimeout: 20_000 }
});
