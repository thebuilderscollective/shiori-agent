// Set the dashboard password. Prompts with echo off, writes only the argon2id hash.
//
//   node scripts/set-dashboard-password.mjs
//
// The plaintext is never stored, printed, or logged. Afterwards, push the new hash to
// Railway with the command this prints.

import { argon2Sync, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, chmodSync } from "node:fs";
import { createInterface } from "node:readline";

const ENV_FILE = ".env.local";
const MIN_LENGTH = 8;

function ask(question, { silent = false } = {}) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });

    if (silent) {
      // Suppress echo while still letting readline handle line editing.
      const output = rl.output;
      rl._writeToOutput = (chunk) => {
        if (chunk.includes(question)) output.write(chunk);
        else output.write("");
      };
    }

    rl.question(question, (answer) => {
      rl.close();
      if (silent) process.stdout.write("\n");
      resolve(answer);
    });
  });
}

const password = await ask("New dashboard password: ", { silent: true });
if (password.length < MIN_LENGTH) {
  console.error(`Too short — use at least ${MIN_LENGTH} characters.`);
  process.exit(1);
}
const again = await ask("Confirm: ", { silent: true });
if (password !== again) {
  console.error("They didn't match. Nothing changed.");
  process.exit(1);
}

const salt = randomBytes(16);
const memory = 65536;
const passes = 3;
const parallelism = 1;
const tag = argon2Sync("argon2id", {
  message: password,
  nonce: salt,
  parallelism,
  tagLength: 32,
  memory,
  passes,
});

const b64 = (buffer) => Buffer.from(buffer).toString("base64").replace(/=+$/, "");
const phc = `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${b64(salt)}$${b64(tag)}`;

// Stored base64: Next's env loader expands `$VAR`, which would destroy the PHC string.
const encoded = Buffer.from(phc, "utf8").toString("base64");

const lines = readFileSync(ENV_FILE, "utf8").split("\n");
let replaced = false;
const next = lines.map((line) => {
  if (/^DASHBOARD_PASSWORD_HASH_B64=/.test(line)) {
    replaced = true;
    return `DASHBOARD_PASSWORD_HASH_B64=${encoded}`;
  }
  return line;
});
if (!replaced) next.push(`DASHBOARD_PASSWORD_HASH_B64=${encoded}`);

writeFileSync(ENV_FILE, next.join("\n").replace(/\n+$/, "\n"));
chmodSync(ENV_FILE, 0o600);

console.log(`\nDASHBOARD_PASSWORD_HASH_B64 ${replaced ? "updated" : "added"} in ${ENV_FILE}.`);
console.log("Only the argon2id hash was written; the password itself is not stored anywhere.\n");

const push = await ask("Push the hash to Railway now? [y/N] ");
if (push.trim().toLowerCase().startsWith("y")) {
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(
    "railway",
    [
      "variables",
      "--service",
      "shiori-simplified",
      "--set",
      `DASHBOARD_PASSWORD_HASH_B64=${encoded}`,
      "--skip-deploys",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  if (result.status === 0) {
    console.log("\nPushed. Redeploy for it to take effect:");
    console.log("  railway up --detach --service shiori-simplified");
  } else {
    console.error("\nRailway command failed — set it manually:");
    console.error(
      '  railway variables --service shiori-simplified \\\n' +
        '    --set "DASHBOARD_PASSWORD_HASH_B64=$(grep \'^DASHBOARD_PASSWORD_HASH_B64=\' .env.local | cut -d= -f2-)"',
    );
  }
} else {
  console.log("\nNot pushed. When you're ready:");
  console.log(
    '  railway variables --service shiori-simplified \\\n' +
      '    --set "DASHBOARD_PASSWORD_HASH_B64=$(grep \'^DASHBOARD_PASSWORD_HASH_B64=\' .env.local | cut -d= -f2-)"',
  );
}
