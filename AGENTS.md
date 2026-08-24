# AGENTS.md — working instructions for this repo

Read `PLAN-COMMITMENT-AGENT.md` before changing anything under `lib/agent/**`.

## What this repo is

Today: a proven-deployable Next.js 16 App Router service on Railway (a ping/pong spike).
Going forward: a conversational commitment agent over Telegram, built on the **OpenAI Agents
SDK for TypeScript** (`@openai/agents`). Not Claude, not the Claude Agent SDK.

## Stack

Next.js 16 App Router · React 19 · TypeScript 6 (strict) · Tailwind 4 · Node ≥22 ·
`@openai/agents@0.14` + `zod@4` · **Supabase** Postgres via `pg` · Telegram Bot API over
plain `fetch` · **Langfuse** for tracing and prompt management.

## Langfuse

Tracing and the prompt registry both run through Langfuse. Project `shiori-simplified`.

**The prompt lives in Langfuse**, name `shiori-commitment-agent`, label `production`.
`lib/observability/prompt.ts` holds `PROMPT_TEMPLATE`, which is both the source uploaded to
Langfuse (`node --env-file=.env.local scripts/upload-prompt.mjs`) and the **fallback** the
SDK uses when Langfuse is unreachable. Edit the prompt in the Langfuse UI day to day; run
`scripts/upload-prompt.mjs --check` to see whether the registry has drifted from the code,
and re-run it without `--check` to publish the code version as a new one. Variables are
`{{current_datetime}}`, `{{timezone}}`, `{{active_commitments}}`, `{{calendar_note}}` —
Langfuse only substitutes double braces.

The prompt is resolved in `runTurn` *before* `run()`, not inside the Agent's `instructions`
callback, so its version is known in time to be attached to the trace and to every
generation. That is what makes "which prompt version produced this reply" answerable.

**There is no official Langfuse integration for the JS Agents SDK.** `lib/observability/
langfuse-processor.ts` is a `TracingProcessor` that translates the SDK's own trace tree into
Langfuse observations. Two hard-won details, both load-bearing:

1. **Next bundles `instrumentation.ts` separately from route handlers**, so module-level
   state is not shared. The Agents SDK keeps trace processors in module state, so
   `setTraceProcessors` must run in the bundle that runs the agent — hence `runTurn` awaits
   `ensureObservability()`. Symptom when this is wrong: `[non-fatal] Tracing client error
   400` (the default OpenAI exporter, still installed) and nothing in Langfuse.
2. **Do not rely on OpenTelemetry's global provider here.** It silently produced
   non-recording spans with no error at all. `lib/observability/setup.ts` creates a
   `NodeTracerProvider` once, keeps it on `globalThis`, and binds it per bundle with
   `setLangfuseTracerProvider`.

Observation types are deliberate: agent → `agent`, function tool → `tool`, the Responses
call → `generation` (carrying model, tokens, cost and the prompt link), each turn →
`chain`. The SDK's top-level `task` span is **dropped** because it duplicates the trace
root; its children are re-parented. Keep it that way — a duplicated root breaks the agent
graph.

### Where the build diverged from `PLAN-COMMITMENT-AGENT.md`

The plan is the intent; these are the deliberate departures, all made while building:

| Plan said | Built instead | Why |
|---|---|---|
| grammY | Telegram Bot API over `fetch` (`lib/telegram/api.ts`) | Only four methods are needed (`sendMessage`, `sendChatAction`, `setWebhook`, `getMe`). A framework would have to be fought for the fast-ack pattern. |
| Supabase JS client | `pg` against the pooler | Needed real SQL: transactions, `on conflict do nothing`, strict insert ordering for session items. |
| `after()` for background work | Module-level coalescing scheduler in `lib/telegram/handle.ts` | Sidesteps the open question about `after()` on the standalone server. The process is long-lived, so a plain timer is enough — and it's the same machinery that does the 1.4s coalescing. |
| ~~Langfuse deferred~~ | **Done** — tracing + prompt management, see the Langfuse section above | The standalone build handles the OTel deps fine. |
| ~~Slice 5 Google Calendar~~ | **Done** — `GoogleCalendar` behind the same `CalendarPort` | The port made it a drop-in, as designed. |

## Dashboard

`/dashboard` is a **read-only** server-rendered view over `lib/dashboard/data.ts`. Rules:

- **Never put a `$` in a `.env.local` value.** Next's env loader (`@next/env`) performs
  `$VAR` expansion, so `$argon2id$v=19$m=65536,…` silently arrives as the mangled
  `=19=65536,t=3,p=1…`. **Quoting does not help** — single and double quotes both still
  expand. Only backslash-escaping or base64 survive, and escaping is worse because
  `node --env-file` does not unescape it, so the app and the scripts would disagree. Hence
  `DASHBOARD_PASSWORD_HASH_B64` holds base64. Anything else secret-shaped with `$` in it
  needs the same treatment.
- Password verification uses `argon2Sync` from `node:crypto` (native, Node ≥24.7), so it
  cannot live in `middleware.ts` — the edge runtime has no such API. Middleware therefore
  handles **only** the `?key=` → cookie exchange (a plain string compare) and passes
  everything else through; the page decides between the dashboard and the login form.

- **Never add a write path here.** The agent is the only thing that mutates state.
- **Only state what the rows support.** The reference mockup showed check-in-time pattern
  inference and a "definition of done"; we store neither, so those panels do not exist. The
  "Evidence" panel renders nothing rather than guessing, and says so. If you add an
  observation, it must be derivable by counting or comparing stored columns.
- **Fail closed.** `dashboardConfigured()` is checked first; with neither
  `DASHBOARD_PASSWORD_HASH_B64` nor `DASHBOARD_TOKEN` set, the page calls `notFound()` so a
  misconfigured deploy cannot expose the data.

## Google Calendar

- **Never fall back to the fake calendar when `CALENDAR_MODE=google`.** A missing or revoked
  connection yields `DisconnectedCalendar`, whose reads throw `CalendarUnavailableError`; the
  tools turn that into a recoverable `{ok:false, reason}` and the prompt tells the agent to
  say the calendar is disconnected. Silently substituting sample data would have the agent
  state invented availability as fact — the one thing invariant 9 forbids.
- **The owner-email check in the callback is load-bearing.** Without it, anyone who reached
  the consent screen could attach their own calendar to this agent.
- The OAuth `state` is HMAC-signed rather than stored — no table, no cleanup, still CSRF-safe.
- The refresh token is AES-256-GCM encrypted with a stored `key_version`. Access tokens are
  cached in memory only; never persist them.
- All-day events are **not** treated as busy. Revisit only with a real reason.

## Conversation sessions

A chat has **many** sessions. A new one starts when the previous is idle past
`SESSION_IDLE_MINUTES` (120), has reached `SESSION_MAX_ITEMS` (500), or the owner sends
`/new`. `sessions.ended_at` marks a retired session; a partial unique index keeps exactly
one open per chat.

**Never truncate replayed history. Roll the session instead.** This is not a style
preference — it is the fix for a production outage. The old `PgSession` replayed only the
newest 120 items; the slice landed between a `function_call` and its `function_call_result`,
OpenAI rejected the replay (`400 No tool call found for function call output`), and because
a failed run persists nothing the session froze at 126 items and **every** later message
reproduced the identical error. There was no user-facing recovery. Rolling instead of
slicing makes a call and its result structurally inseparable.

Consequences to preserve:

- `getItems()` returns the whole session. It honours an explicit `limit` from the SDK but
  never imposes one of its own.
- Overflow above the rollover rules is handled by **server-side** compaction
  (`modelSettings.contextManagement`, `COMPACT_THRESHOLD_TOKENS`), which leaves our stored
  transcript intact. Do **not** adopt `OpenAIResponsesCompactionSession`: it clears the
  underlying session and writes summaries back, destroying the verbatim history that a
  future conversation-recall tool would search.
- `clearSession()` and `endOpenSession()` retire a session, they do not delete rows. The
  transcript stays for the dashboard and for later recall.
- Langfuse `groupId` is `chatId:seq`, so each conversation is its own navigable session
  rather than one endless stream.
- **Commands are handled before the agent runs** (`lib/telegram/handle.ts`), so `/new` still
  works when the conversation itself is in a state the model rejects. That is the recovery
  path — keep it ahead of `runTurn`.

Clearing a session loses conversational continuity only. Commitments live in their own
tables and are re-injected into the prompt every turn, so a rollover is never amnesia.

## Locked decisions and environment (2026-07-30)

| | |
|---|---|
| Model | **`gpt-5.4-mini`** via `OPENAI_MODEL`. Never hardcode a model id in source. |
| Reasoning | `OPENAI_REASONING_EFFORT=low`, passed as `modelSettings: { reasoning: { effort } }`. **Must be set explicitly** — this family defaults to `effort: none`, i.e. no reasoning at all. Never leave it unset. |
| Database | **Supabase** project `shiori-simplified`, ref `cycmbavpasfzpmacduqq`, `ap-southeast-1`. Already linked. Migrations are `supabase/migrations/*.sql` + `supabase db push`. Never touch ref `kgpbhyajuvxywowvsgrm` — that is the sibling project. |
| Pooler host | `aws-0-ap-southeast-1.pooler.supabase.com:5432`. **`aws-1-` also resolves in DNS but does not host this tenant** — it fails with `tenant/user ... not found`. Never pick a pooler host by DNS resolution. The authoritative value is written by `supabase link` to `supabase/.temp/pooler-url` — read that. |
| Approvals / HITL | **none.** No `needsApproval` on any tool. The agent confirms in prose and acts. |
| Calendar | `CALENDAR_MODE=google`. Read-only scopes: `calendar.events.readonly` + `calendar.freebusy`. **No calendar writes exist, and no write scope is requested.** |
| Railway | project `shiori-spike`, service **`shiori-simplified`** (`2e11152c-b03b-4879-9b05-cd4f4abccd26`), env `production` (`0a533591-3fce-4904-8fb3-84d0f52346e7`). This directory is `railway link`ed to it — `railway up` deploys here. |
| Public URL | `https://shiori-simplified-production.up.railway.app` → port 8080. Telegram webhook and the Google redirect URI both derive from this. |
| Timezone | `Asia/Singapore` (`OWNER_TIME_ZONE`). |
| Sessions | `SESSION_IDLE_MINUTES=120`, `SESSION_MAX_ITEMS=500`, `COMPACT_THRESHOLD_TOKENS=100000`. Rolls, never truncates. |
| Dashboard | `/dashboard`, read-only. Two ways in: **password** (form → argon2id → signed session cookie) or **token link** (`DASHBOARD_TOKEN` as `?key=`). |
| Dashboard password | `DASHBOARD_PASSWORD_HASH_B64` when set; otherwise the **built-in default `demo-123`** from `lib/dashboard/auth.ts`. The default is published in source and protects nothing — `usingDefaultPassword()` drives a visible warning on `/`, on the login screen, and inside the dashboard so it cannot quietly become permanent. Owner's explicit choice; change with `npm run dashboard:password`. |

**Credentials live in `.env.local`** (mode 0600, gitignored), copied from
`playground/shiori-spike` and repointed at the new infrastructure. Every key is populated and
verified — see `SETUP-EVIDENCE.md`. The commented-out `# MOVED-ASIDE` Supabase lines belong
to the sibling project: **do not uncomment them.** Never print a value from this file.

## Commands

```sh
npm run dev            # local dev server
npm run check          # tsc --noEmit && eslint .   ← must pass before any commit
npm run build          # includes postbuild standalone asset copy
npm run start          # production wrapper (forces HOSTNAME=0.0.0.0)
BASE_URL=… npm run smoke
npm run evals          # (once slice 6 lands) behavioural scenario suite

supabase link --project-ref <ref>    # once, after the new project exists
supabase migration new <name>
supabase db push                     # applies supabase/migrations/*.sql
```

## Rules that are load-bearing

**Do not remove `process.env.HOSTNAME = "0.0.0.0"` from `scripts/start.mjs`.** Railway
injects `HOSTNAME` as the container hostname; the standalone Next server then binds to that
single interface and the Railway edge serves 502s on an otherwise `SUCCESS` deploy. This cost
a debugging cycle once already — see `SPIKE-EVIDENCE.md`.

**`lib/agent/**` and `lib/domain/**` must not import from `next/*`.** The agent core stays
framework-free so it can move to a separate Railway worker, and so the eval harness can call
it directly. Next-specific glue lives in `app/**` and `lib/telegram/**` only.

**`lib/agent/run.ts` is the single entry point** into the agent. The Telegram webhook, the
dev console route, and the eval harness all call the same `runTurn()`. No second path.

**Verify SDK APIs against the installed types, not from memory.** The Agents SDK moves fast
and is pre-1.0. When unsure, read
`node_modules/@openai/agents-core/dist/*.d.ts` — that is ground truth. Known-correct as of
`0.14.1`:

- `run(agent, input, { context, session, maxTurns, signal, stream, conversationId })`
- `Session` = `getSessionId()` · `getItems(limit?)` · `addItems(items)` · `popItem()` ·
  `clearSession()`. No SQL-backed session ships with the JS SDK; ours is `lib/agent/session/pg.ts`.
- Zod tool schemas require `strict: true` (the default) — prefer `.nullable()` over
  `.optional()`.
- Not used here, but exists if v1 assumptions change: `needsApproval` ·
  `result.interruptions` · `state.approve()/reject()` · `RunState.fromString(agent, str)`
  (async, takes the agent) · `fromStringWithContext`.

## Design invariants — these are the product, not style preferences

1. **No flows, no wizards, no state machines** in conversation handling. The agent loop
   decides what happens next. If you find yourself writing `if (step === 2)`, stop.
2. **Never set `outputType` on the conversational agent.** Final output is plain text for
   Telegram. Structure belongs in tool arguments.
3. **One agent.** No handoffs, no router agent, until the plan says otherwise.
   And **no approval prompts**: don't add `needsApproval`, and don't hand-roll a
   "reply YES to confirm" step — that is the same thing wearing a disguise. The agent states
   what it did, and `commitment_events` makes it reversible.
4. **Date and interval arithmetic goes in tools, never the model.** `find_free_blocks`
   computes gaps in TypeScript.
5. **Tools take semantic arguments only.** No `ownerId`, no `chatId` — those come from
   `runContext.context`.
6. **Tools return compact JSON and never throw for expected failures.** Return
   `{ ok: false, reason: "…" }` so the model can recover inside the same turn.
7. **All times `timestamptz` UTC in the database.** Render in the owner's timezone at the
   edges. The instruction header carries today's date and timezone.
8. **`commitment_events` is append-only.** Never update or delete a row in it.
9. **`session_items` stores `AgentInputItem` JSON verbatim.** Do not normalise it into a
   custom message shape — reasoning and function-call items must round-trip exactly.

## Security

- The Telegram webhook is public. Always verify `X-Telegram-Bot-Api-Secret-Token` **and**
  allowlist the owner's `from.id`. Strangers get no reply.
- Dedupe every update by `update_id` (primary key + `ON CONFLICT DO NOTHING`) before doing
  work. Telegram retries; duplicate writes are the consequence.
- Secrets live in Railway env vars. Never commit `.env`. `.env.example` documents the keys.

## When a conversation goes wrong

Diagnose in this order: **(1)** was a tool missing, badly named, or returning a shape the
model couldn't use? **(2)** was the instruction header wrong or stale? **(3)** only then,
the prompt. Most bad turns are bad tool surfaces. Piling rules into the prompt turns the
agent back into a form — that is the failure mode this whole design exists to avoid.

## Evidence discipline

Every slice ends with a recorded, reproducible check, in the style of `SPIKE-EVIDENCE.md`:
the command run, the timestamp, the deployment id, and the observed result. "It worked when
I tried it" is not evidence. Behavioural changes to the agent additionally need the eval
suite run before and after.

## Not in scope (do not build speculatively)

Multi-user or auth · scheduled/proactive nudges · Gmail or email correlation · a rich web UI
(the dev console is for prompt iteration only) · multi-agent handoffs · streaming responses
(use a typing indicator instead) · approval flows · **any calendar write** (no scope for it).
