// Publish the in-code prompt template to Langfuse as the `production` version.
//
//   node --env-file=.env.local scripts/upload-prompt.mjs          # publish
//   node --env-file=.env.local scripts/upload-prompt.mjs --check  # compare only
//
// Langfuse is the registry you edit day to day. This script exists so the in-code
// fallback and the registry can be brought back into agreement deliberately, and so a
// fresh Langfuse project can be seeded in one command.

import { readFileSync } from "node:fs";
import { LangfuseClient } from "@langfuse/client";

const PROMPT_NAME = "shiori-commitment-agent";
const LABEL = "production";

// Read the template out of the TS module without needing a TS loader.
const source = readFileSync("lib/observability/prompt.ts", "utf8");
const match = source.match(/export const PROMPT_TEMPLATE = `([\s\S]*?)`;/);
if (!match) {
  console.error("Could not find PROMPT_TEMPLATE in lib/observability/prompt.ts");
  process.exit(1);
}
const template = match[1];

const declared = [...template.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
const variables = [...new Set(declared)].sort();

if (!process.env.LANGFUSE_PUBLIC_KEY || !process.env.LANGFUSE_SECRET_KEY) {
  console.error("LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY must be set.");
  process.exit(1);
}

const langfuse = new LangfuseClient({
  baseUrl: process.env.OPENAI_API_BASE,
});
const checkOnly = process.argv.includes("--check");

let current = null;
try {
  current = await langfuse.prompt.get(PROMPT_NAME, {
    label: LABEL,
    type: "text",
    cacheTtlSeconds: 0,
  });
} catch {
  console.log(`No existing \`${LABEL}\` version of ${PROMPT_NAME}.`);
}

if (current && current.prompt === template) {
  console.log(
    JSON.stringify(
      { prompt: PROMPT_NAME, label: LABEL, version: current.version, status: "in sync", variables },
      null,
      2,
    ),
  );
  process.exit(0);
}

if (checkOnly) {
  console.log(
    JSON.stringify(
      {
        prompt: PROMPT_NAME,
        label: LABEL,
        version: current?.version ?? null,
        status: current ? "DRIFTED from the in-code template" : "missing in Langfuse",
        hint: "run without --check to publish the in-code template as a new version",
      },
      null,
      2,
    ),
  );
  process.exit(current ? 1 : 1);
}

const created = await langfuse.prompt.create({
  name: PROMPT_NAME,
  type: "text",
  prompt: template,
  labels: [LABEL],
  config: {
    // Recorded for reference; the app reads the model from its own environment.
    model: process.env.OPENAI_MODEL ?? "gpt-5.4-mini",
    reasoning_effort: process.env.OPENAI_REASONING_EFFORT ?? "low",
  },
});

console.log(
  JSON.stringify(
    {
      prompt: PROMPT_NAME,
      label: LABEL,
      version: created.version,
      status: current ? "published new version" : "created",
      variables,
    },
    null,
    2,
  ),
);
