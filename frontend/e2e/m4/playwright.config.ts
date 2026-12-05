import { defineConfig } from "@playwright/test";
import { readFileSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const root = path.resolve("C:/dev/ritomer/out/ux96-m3-integrated");
if (process.env.M4_QUALIFICATION !== "M4-052-LOCAL" || realpathSync.native(root) !== root) {
  throw new Error("Cette recette exige le superviseur M4 et sa cible jetable.");
}
const marker = JSON.parse(readFileSync(path.join(root, "campaign-active.json"), "utf8"));
const manifest = readFileSync("C:/dev/ritomer/out/m4-052-local/campaign/manifest.json");
if (!Number.isSafeInteger(marker.pid) || marker.pid <= 0 ||
    marker.manifest.toLowerCase() !== createHash("sha256").update(manifest).digest("hex")) {
  throw new Error("Identité de campagne invalide.");
}

export default defineConfig({
  testDir: ".", testMatch: "mapping-assistant.spec.ts", workers: 1, retries: 0,
  outputDir: path.join(root, "private", "playwright"), timeout: 900_000, globalTimeout: 960_000,
  expect: {timeout: 15_000}, reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:5173", browserName: "chromium", headless: true,
    launchOptions: {executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
      args:["--disable-background-networking","--disable-component-update","--no-first-run","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]},
    viewport: {width:1440,height:900}, actionTimeout:15_000, navigationTimeout:25_000,
    acceptDownloads:false, trace:"off", video:"off", screenshot:"off"
  }
});
