#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const railwayPackage = "@railway/cli@5.28.1";
const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";
const baseArguments = ["--yes", railwayPackage];

function stop(message) {
  console.error(`\nDeployment stopped: ${message}`);
  process.exit(1);
}

function railway(args, { input, capture = false, allowFailure = false } = {}) {
  const result = spawnSync(npxCommand, [...baseArguments, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    input,
    stdio: ["pipe", capture ? "pipe" : "inherit", "inherit"],
  });

  if (result.error || result.status !== 0) {
    if (allowFailure) return "";
    stop("Railway failed. Fix the visible error and run again.");
  }

  return capture ? result.stdout.trim() : "";
}

// ── Load .env.local ──────────────────────────────────────────────────────────
const envPath = resolve(import.meta.dirname, "..", ".env.local");
let envFile;
try {
  envFile = readFileSync(envPath, "utf8");
} catch {
  stop(".env.local not found. Create it first.");
}

const envVars = {};
for (const line of envFile.split("\n")) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const eq = trimmed.indexOf("=");
  if (eq === -1) continue;
  const key = trimmed.slice(0, eq).trim();
  let value = trimmed.slice(eq + 1).trim();
  // Strip surrounding quotes
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  envVars[key] = value;
}

// ── Validate required vars ───────────────────────────────────────────────────
const required = [
  "SUPABASE_DATABASE_POOLER_URL",
  "OPENAI_API_KEY",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_WEBHOOK_SECRET",
  "TELEGRAM_OWNER_USER_ID",
];

const missing = required.filter((k) => !envVars[k]);
if (missing.length > 0) {
  stop(`missing in .env.local: ${missing.join(", ")}`);
}

// ── Step 1: Sync env vars (parallel) ─────────────────────────────────────────
console.log("1/2 Syncing environment variables to Railway…");
const entries = Object.entries(envVars).filter(([, v]) => v);
const skipped = Object.entries(envVars).filter(([, v]) => !v);
for (const [key] of skipped) {
  console.log(`  ${key}… (skipped, empty)`);
}

await Promise.all(entries.map(([key, value]) => {
  const child = spawn(npxCommand, [...baseArguments, "variable", "set", key, "--stdin", "--skip-deploys"], {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["pipe", "ignore", "ignore"],
  });
  child.stdin.write(value);
  child.stdin.end();
  return new Promise((resolve, reject) => {
    child.on("close", (code) => {
      if (code === 0) {
        console.log(`  ${key}… ✓`);
        resolve();
      } else {
        reject(new Error(`Failed to set ${key} (exit ${code})`));
      }
    });
    child.on("error", reject);
  });
}));

// ── Step 2: Deploy ───────────────────────────────────────────────────────────
console.log("2/2 Deploying…");
railway(["up", "--ci"]);

console.log("\nDone. Run `railway status` to check the deployment.");
