# Setup evidence: shiori-simplified provisioning

Status: **Provisioned**, and since built on — see "Build evidence: v1 commitment agent" at
the end of this file, which supersedes anything here that it contradicts.
Recorded 2026-07-30. See `PLAN-COMMITMENT-AGENT.md` §13 for the decisions this implements.

## Railway

- Workspace: Rajat Goyal's Projects
- Project: `shiori-spike` / `d8806797-6bb9-495b-8e10-b13122a6eff6`
- Environment: `production` / `0a533591-3fce-4904-8fb3-84d0f52346e7`
- **New service: `shiori-simplified` / `2e11152c-b03b-4879-9b05-cd4f4abccd26`**
- Domain `8a5c819a-22cb-40ab-9105-e61c0f74601a`:
  <https://shiori-simplified-production.up.railway.app>, target port 8080,
  sync status `ACTIVE` at `2026-07-30T06:22:07.117Z`.
- This directory is `railway link`ed to that project/environment/service, so
  `railway up` deploys here. (Superseded: a deployment now exists — see "Build evidence".)

Pre-existing services in the same project, untouched: `shiori-spike`
(`15ab9853-…`, the ping spike) and `shiori-slice-01` (`85bc7677-…`).

### Constraint discovered

The Railway **MCP** token expired partway through this session (`whoami` →
`Unauthorized`) while the **CLI** session stayed valid. Service creation went through MCP;
domain generation had to fall back to `railway domain --port 8080`. If MCP calls start
returning `Unauthorized`, the CLI is the fallback, not a blocker.

## Supabase

- Organization: `ircrqiipnjvoxtotyogs`
- **New project: `shiori-simplified`**, ref `cycmbavpasfzpmacduqq`, region
  `ap-southeast-1`, status `ACTIVE_HEALTHY`, created `2026-07-30T04:53:44.993Z`.
- API URL: `https://cycmbavpasfzpmacduqq.supabase.co`
- Pooler host: `aws-0-ap-southeast-1.pooler.supabase.com:5432`.
  **Corrected during the build.** This was first recorded as `aws-1-…:6543`, chosen because
  that hostname resolved in DNS. It resolves but does not host this tenant. See the
  constraint under "Build evidence" below.
- DB password: 32-char alphanumeric, generated locally. Alphanumeric **on purpose** so the
  pooler URL needs no percent-encoding.
- `supabase link --project-ref cycmbavpasfzpmacduqq` succeeded.

The existing `shiori-spike` Supabase project (`kgpbhyajuvxywowvsgrm`) is **not** used by
this build and its credentials were commented out of the local `.env.local`.

### Verification

- `supabase migration list --linked` → `Connecting to remote database...` then
  `{"migrations":[],"message":"Migrations listed"}`. The pooler URL and password are
  correct, and the schema is empty as expected.
- `GET https://cycmbavpasfzpmacduqq.supabase.co/rest/v1/` with the `sb_secret_…` key →
  **HTTP 200**.

## OpenAI

- `GET /v1/models` with the inherited key → 122 models. `gpt-5.4-mini`, `gpt-5.4-nano`,
  `gpt-5.6-terra`, and `gpt-4o` are all available.
- **Pinned: `gpt-5.4-mini`** ($0.75/1M in, $4.50/1M out, 400k context, 128k max output),
  at `reasoning.effort: low`. Rationale and the rejected alternatives are in plan §13.
- Live check against `POST /v1/responses` with `reasoning.effort: low`, one `strict`
  function tool, and an availability question:

  ```
  status: completed
  output item types: ['reasoning', 'function_call']
  reasoning tokens: 52
  tool call made: True
  tokens in/out: 75 / 74
  ```

  So on this key the model does real reasoning *and* emits the tool call — the two
  behaviours the whole design rests on.

### Constraint discovered

`reasoning.effort` **defaults to `none`** on the gpt-5.4 family. Omit it and the request
silently returns a non-reasoning response with zero reasoning tokens. `OPENAI_REASONING_EFFORT`
exists so this is never left implicit; the agent must forward it as
`modelSettings: { reasoning: { effort } }`.

## Google Calendar

Not re-provisioned. The inherited OAuth client, secret, owner email, and token encryption
key are carried over from `playground/shiori-spike`, whose `.env.example` documents the
consent screen as already configured for `openid`, `email`,
`calendar.events.readonly`, and `calendar.freebusy`.

**Outstanding, needed only at slice 5:** add
`https://shiori-simplified-production.up.railway.app/api/google-calendar/callback`
to the OAuth client's authorized redirect URIs, and run the owner consent flow once against
the new Supabase project. Neither blocks slices 0–4.

## Local credentials

`.env.local` — copied from `playground/shiori-spike/.env.local`, mode `0600`, matched by
`.gitignore` (`.env.*`). Every key is populated. Changed from the source copy:

| Key | Value |
|---|---|
| `OPENAI_MODEL` | `gpt-5.6-terra` → `gpt-5.4-mini` |
| `OPENAI_REASONING_EFFORT` | added, `low` |
| `OPENAI_PROMPT_VERSION` | `shiori-s01-v1` → `commitment-agent-v1` |
| `PUBLIC_APP_BASE_URL` | `http://localhost:3000` |
| `DEPLOYED_APP_BASE_URL` | `https://shiori-simplified-production.up.railway.app` |
| `RAILWAY_SERVICE_ID` | `85bc7677-…` → `2e11152c-…` |
| `SUPABASE_URL` / `SUPABASE_SECRET_KEY` / `SUPABASE_DATABASE_POOLER_URL` | repointed at the new project; the previous values are commented out, not deleted |
| `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD` | added |

Railway env vars are now set — the 10 the runtime actually reads. `SUPABASE_SECRET_KEY`,
`SUPABASE_URL`, the dashboard secrets, and the Google credentials were deliberately **not**
pushed to the host: nothing running there reads them yet.

---

# Build evidence: v1 commitment agent

Status: **Deployed and verified.** Recorded 2026-07-30.

## Deployment

- Railway service `shiori-simplified`, deployment `8f28f049-fcd2-4baf-a8b6-7048a96acf8d`,
  deployed from the local directory with `railway up --detach` (no git).
- Live at <https://shiori-simplified-production.up.railway.app>; `/health` returned 200
  roughly 70 seconds after upload.
- 10 runtime environment variables set on the service — only the ones the runtime reads.
- Migration `0001_init.sql` applied: 7 tables, RLS enabled with no policies on all of them.
- Telegram webhook pointed at `/api/telegram` for `@shiori_shared_bot` (id `8928671915`);
  `getWebhookInfo` reports `pending_update_count: 0`, `last_error_message: null`.

## Checks that passed

`npm run check` — clean. `npm run build` — clean, standalone output produced.

`BASE_URL=https://shiori-simplified-production.up.railway.app npm run smoke` passed at
`2026-07-30T08:10:01.887Z`: `/health` 200, landing page 200, `/api/telegram` **403** with no
secret token and **403** with a wrong one.

Behavioural checks against a real model and a real database:

| Scenario | Result |
|---|---|
| "what are my active commitments?" on an empty store | "None right now." — no invented data |
| "I have another task, I need to create some videos" | Created it from the single message. **No interrogation.** |
| "for the workshop, need them by next Friday" | Updated the same commitment; stored `Fri 07 Aug 00:00` local; said "7 Aug 2026" back |
| "do I have two 60 minute blocks?" | Called `find_free_blocks`, returned two real gaps, disclosed the placeholder calendar unprompted |
| "how's that video thing going?" | Resolved the vague reference to the right commitment without asking |
| "should I take on another video project?" (a question) | **Created nothing.** Pushed back with real calendar context. |
| "three 8-hour blocks before Monday?" | "No" plus alternatives — did not manufacture availability |
| Three messages in a burst | **One** run, inputs joined, one commitment created |
| Update id replayed | `duplicate update 9001 ignored` |
| Message from user id `111` | `ignoring message from unauthorised user 111` |
| Full process restart, then "what did I ask you earlier?" | Answered correctly from Postgres |
| Deployed instance, synthetic update | Turn completed in 5.0s, `status: done` |

Turn latency: 2.5–5.0s on `gpt-5.4-mini` at `effort: low`.

Test data was cleared after these checks, so the owner's store starts empty.

## Constraints discovered

**The Supabase pooler host cannot be chosen by DNS.** `aws-1-ap-southeast-1.pooler.supabase.com`
resolves fine but rejects this tenant with `(ENOTFOUND) tenant/user postgres.cycmbavpasfzpmacduqq
not found`. The correct host is `aws-0-ap-southeast-1.pooler.supabase.com:5432`, found by
connecting to each candidate and running a query. Resolution is not reachability.

**The standalone Next server renames its process to `next-server`,** so
`pkill -f scripts/start.mjs` does not match it. A stale process kept serving port 3100 and
made a correct config change look like it had failed.

**`@openai/agents` survives the Next standalone build.** This was the plan's top risk
(open question #1); it needed no `serverExternalPackages` entry and no build configuration.

**`reasoning.effort` must be sent explicitly** — see the OpenAI section above.

## Not verified

`sendMessage` to the owner's real Telegram chat. Telegram returns `Bad Request: chat not
found` until the owner opens the conversation with the bot, so the last hop can only be
confirmed by the owner sending the first message.

---

# Build evidence: Langfuse tracing and prompt management

Status: **Live in production.** Recorded 2026-07-30.

## What was added

- `lib/observability/setup.ts` — idempotent wiring, safe to call from any bundle.
- `lib/observability/langfuse-processor.ts` — `TracingProcessor` translating the Agents SDK
  trace tree into Langfuse observations. There is **no official Langfuse integration for the
  JS Agents SDK**; Langfuse maintainers point at exactly this approach
  ([discussion 9144](https://github.com/orgs/langfuse/discussions/9144)).
- `lib/observability/prompt.ts` — the prompt template, plus Langfuse-backed resolution with
  the template itself as the SDK-level `fallback`.
- `scripts/upload-prompt.mjs` — publish / drift-check the registry against the code.
- `instrumentation.ts` — starts the pipeline at boot.

Installed: `@langfuse/tracing`, `@langfuse/otel`, `@langfuse/client`,
`@opentelemetry/sdk-node`, `@opentelemetry/sdk-trace-node`. The official Langfuse agent
skill (`langfuse/skills`) was installed and followed for this work.

## Verification

Prompt `shiori-commitment-agent` created at **version 1**, label `production`, variables
`active_commitments`, `calendar_note`, `current_datetime`, `timezone`.

A trace fetched back from the API after a two-turn conversation:

```
trace 6966b05257633b774bb140c2b23c9e54  session=lf-audit  cost=$0.0032  latency=4.127s
root observations: 1

[AGENT     ] commitment-turn
   [AGENT     ] Shiori
      [CHAIN     ] turn 1
         [GENERATION] responses.create  gpt-5.4-mini-2026-03-17 in=1465 out=74 prompt=shiori-commitment-agent v1
         [TOOL      ] list_commitments
      [CHAIN     ] turn 2
         [GENERATION] responses.create  gpt-5.4-mini-2026-03-17 in=1861 out=84 prompt=shiori-commitment-agent v1
```

Audited against <https://langfuse.com/docs/observability/best-practices>: model name, token
usage, cost, descriptive trace name, correct nesting, most-specific observation types, tool
as a sibling of the generation that requested it, trace input/output limited to the user
message and the reply, `sessionId` per chat, `userId`, and tags
(`source:`, `calendar:`, `model:`).

Production traces confirmed separately — one turn through the deployed webhook produced a
trace with `environment=production` and `source:telegram`, while local console runs land as
`development`.

**Fallback verified by breaking it on purpose.** With `LANGFUSE_BASE_URL` pointed at
`https://langfuse.invalid`:

```
[Langfuse SDK] [ERROR] Error fetching prompt 'shiori-commitment-agent-label:production': fetch failed
[langfuse] flush failed: getaddrinfo ENOTFOUND langfuse.invalid
```

…and the agent still answered correctly from the in-code template. A Langfuse outage
degrades the prompt registry and observability; it does not stop the bot.

## Constraints discovered

**Next bundles `instrumentation.ts` separately from route handlers.** Module-level state is
not shared, so `setTraceProcessors` called only from instrumentation configured a different
copy of the Agents SDK than the one running the agent. The default OpenAI exporter stayed
installed there and logged `[non-fatal] Tracing client error 400` while nothing reached
Langfuse. Fix: `runTurn` awaits `ensureObservability()`, which is idempotent via `globalThis`.

**OpenTelemetry's global provider could not be relied on.** After the bundling fix the 400
stopped, but still no spans arrived — `startObservation` was returning non-recording spans
with no error of any kind. A standalone Node probe with the identical Langfuse setup exported
fine, which localised it to Next. Fix: create a `NodeTracerProvider` explicitly and bind it
per bundle with `setLangfuseTracerProvider` rather than depending on global registration.

**The SDK's top-level `task` span duplicates the trace root.** It produced a second
root-level node with the same name as the trace. Dropped, with its children re-parented onto
the root.

---

# Build evidence: read-only weekly dashboard

Status: **Deployed.** Recorded 2026-07-30.

`/dashboard` on the existing service. Built from stored data only — `commitments`,
`commitment_events`, `runs` — using the supplied mockup as a visual reference rather than a
spec.

## What it shows, and what it deliberately does not

Rendered: the week's outcome (due / done / open / dropped), a weekly activity log from the
event table, all-time counts, past-due-and-still-open, and the full commitment ledger with
status chips and "moved N×" markers derived from `rescheduled` events. Week navigation via
`?week=-1`.

Omitted on purpose: the mockup's pattern-inference panel ("3 of 3 commitments checked before
lunch were completed") and "definition of done" both need check-in data that is not
recorded. Rather than invent them, the Evidence panel renders only claims the rows support
and otherwise says there is not enough history.

## Access control

`middleware.ts` gates the route on `DASHBOARD_TOKEN`: a `?key=` query param is exchanged for
an httpOnly cookie scoped to `/dashboard`, and the route **404s when the variable is unset**
so a misconfigured deploy fails closed. Verified against production:

| Request | Result |
|---|---|
| `/dashboard` with no token | **404** |
| `/dashboard?key=wrong` | **404** |
| `/dashboard?key=<valid>` | **307** to the clean URL, cookie set |
| `/dashboard` with the cookie | **200** |

## Verification

`npm run check` clean; `npm run build` clean (middleware compiled as `ƒ Proxy`).

Rendered states were exercised against seeded history covering completed, dropped, paused
and multiply-rescheduled commitments across two week windows, screenshotted at 1280px and
390px. No horizontal overflow at 390px. The seed rows were removed afterwards; the owner's
four real commitments were untouched.

Grammar bug found and fixed by looking at the output: a single due commitment produced
"None of one commitments were completed". Singular cases are now handled separately.

Production after deploy: headline `One commitment was due this week, and it's still open.`,
ledger showing the four real commitments, `npm run smoke` still passing.

---

# Build evidence: dashboard password login

Status: **Deployed.** Recorded 2026-07-30.

Both entry paths now work and land on the same read-only view:

- **Password** → argon2id verify (`argon2Sync`, native in Node ≥24.7) → HMAC-signed session
  cookie, 12-hour TTL. Rate limited to 10 attempts per 15 minutes per forwarded IP, plus a
  250 ms constant delay on top of argon2's own cost.
- **Token link** → `?key=` exchanged for a 90-day cookie, redirecting to strip the token
  from the address bar.

Fails closed: with neither `DASHBOARD_PASSWORD_HASH_B64` nor `DASHBOARD_TOKEN` set, the page
calls `notFound()`.

## Verification

Local, against a throwaway password generated and discarded inside a single command:

| Check | Result |
|---|---|
| Bare visit | login form, `Commitment ledger` absent from the HTML |
| Wrong password | 303 → `?error=bad` |
| Correct password | 303 → `/dashboard`, session cookie set |
| Dashboard with session | renders, 4 ledger rows |
| Forged session cookie | rejected, login form again |
| Token link | still 307 → cookie |

Production, after deploy: bare visit shows the login form and leaks no data, token cookie
still serves the ledger (4 rows, chips `OPEN, OPEN, ✓ DONE, ✓ DONE`), `npm run smoke` green.

## Constraints discovered

**Next's env loader expands `$VAR`, which silently destroys an argon2id PHC string.**
`DASHBOARD_PASSWORD_HASH=$argon2id$v=19$m=65536,…` arrived in `process.env` as
`=19=65536,t=3,p=1…` — 97 chars in the file, 54 in the process. It failed as
`error=unset` rather than as an error.

Tested all the obvious encodings through `@next/env`:

```
bare              BROKEN -> "=19=65536,t=3,p=1"
single-quoted     BROKEN -> "=19=65536,t=3,p=1"
double-quoted     BROKEN -> "=19=65536,t=3,p=1"
backslash-escaped OK
base64            OK
```

**Quoting does not help.** Base64 was chosen over escaping because `node --env-file` does
*not* unescape `\$`, so an escaped value would be read correctly by Next and incorrectly by
every script — a silent disagreement. Hence `DASHBOARD_PASSWORD_HASH_B64`.

**`request.url` is the container's own address behind Railway's proxy.** The login route
redirected to `https://0.0.0.0:8080/dashboard`, and the `secure` cookie flag derived from the
same value would never have been set in production. Both now come from `x-forwarded-host` /
`x-forwarded-proto`. Verified live: redirect origin is the public host, and the cookie carries
`Secure; HttpOnly; SameSite=lax`. This class of bug is invisible locally.

## Outstanding

`DASHBOARD_PASSWORD_HASH_B64` is intentionally **empty** in both `.env.local` and Railway. A
password could not be set without it passing through the session transcript, so the owner
sets their own: `npm run dashboard:password` (prompts with echo off, offers to push the hash
to Railway). Until then the login form says so and the token link is the way in.

---

# Build evidence: Google Calendar, read-only

Status: **Deployed, awaiting the owner's one-time consent.** Recorded 2026-07-30.
`CALENDAR_MODE=google` locally and on Railway.

Migration `0002_google_credentials.sql` applied: encrypted refresh token, `key_version`,
granted scopes, and revocation columns, RLS enabled.

## Verified before asking for consent

AES-256-GCM against the real `GOOGLE_TOKEN_ENCRYPTION_KEY`: 32-byte key, round-trip OK, and
a flipped ciphertext byte is **rejected** by the auth tag.

Production authorisation URL:

```
redirect_uri : https://shiori-simplified-production.up.railway.app/api/google-calendar/callback
scopes       : openid · email · calendar.events.readonly · calendar.freebusy
access_type  : offline   prompt: consent   login_hint: rajat1881@gmail.com
```

`access_type=offline` + `prompt=consent` are what make Google issue a refresh token at all.
No write scope is requested.

| Check | Result |
|---|---|
| `/api/google-calendar/start` unauthenticated | **404** |
| `/api/google-calendar/start` with dashboard cookie | 302 to Google |
| Callback with a forged `state` | 303 → `?google=state`, nothing stored |
| Agent asked for availability with no connection | *"I can't tell — your calendar isn't connected."* No invented times. |
| Dashboard panel | "Google Calendar, not connected" + Connect button |
| `npm run smoke` | passed |

## The decision worth keeping

**No silent fall back to the fake calendar.** With `CALENDAR_MODE=google` and no connection,
reads raise `CalendarUnavailableError`, the tools return a recoverable reason, and the prompt
instructs the agent to say the calendar is disconnected. Substituting the sample week would
have produced confident, entirely fictional availability — the worst possible failure for
this product.

## Constraints and choices

- **All-day events are not counted as busy.** Birthdays, travel notes and out-of-office
  markers would otherwise erase whole days of genuine availability. Cancelled events,
  events marked "free", and declined invitations are skipped too.
- `events.list` is used rather than `freeBusy`, because the `events.readonly` scope is
  already granted and titles make "what does my week look like" answerable.
- OAuth `state` is HMAC-signed with `DASHBOARD_SESSION_SECRET` — stateless, no table.
- A 401 from Google or an `invalid_grant` on refresh marks the row revoked, so the dashboard
  prompts a reconnect instead of every turn failing quietly.

## Outstanding

One click by the owner: dashboard → **Connect Google Calendar** → consent. Until then the
agent correctly reports that it cannot see the calendar.

---

# Build evidence: default password and entry points

Status: **Deployed.** Recorded 2026-07-30. Owner's explicit request.

`lib/dashboard/auth.ts` now exports `DEFAULT_PASSWORD = "demo-123"`, used whenever
`DASHBOARD_PASSWORD_HASH_B64` is unset, so a deployment with no configuration is usable
immediately. Compared with `timingSafeEqual` rather than argon2: the value is published in
source, so hashing would add cost without adding secrecy.

`/` was rewritten from a dead-end notice into an entry point: a link to the dashboard, the
token-link alternative, and a link to the bot. The login screen shows the password field plus
the token-link fallback.

**The trade-off is surfaced in the product, not buried.** `usingDefaultPassword()` drives a
warning in three places — the landing page, the login screen, and a yellow band inside the
dashboard itself — each naming the default and the command to replace it. A published default
password on an endpoint holding real personal commitments is only defensible if it is
impossible to forget about.

## Verified in production

| Check | Result |
|---|---|
| `/` headline, dashboard link, default notice, Telegram link | all present |
| `/dashboard` unauthenticated | login form; `Commitment ledger` absent from the HTML |
| Login with `demo-123` | 303 → `/dashboard`, session cookie set |
| Login with `nope` | 303 → `?error=bad` |
| Dashboard after login | 4 ledger rows, default-password banner, calendar panel |
| `npm run smoke` | passed (landing assertions updated to the new copy) |

`scripts/set-dashboard-password.mjs` minimum length relaxed from 10 to 8 so short choices are
possible, matching the default's own length.

---

# Incident and fix: wedged conversation, 2026-07-31

## What happened

Three consecutive Telegram messages failed with the same error:

```
400 No tool call found for function call output with call_id call_ZhKJIfask9K3Dymg825ln3Ht
```

## Root cause

`PgSession.getItems()` replayed only the newest 120 items. The session had grown to 126, so
the six oldest were dropped — and the sixth was a `function_call`:

```
dropped: message, reasoning, message, message, reasoning, function_call   ← pos 5
window began at pos 6: function_call_result                              ← orphan
```

Every replay therefore started with a tool result whose call had just been trimmed away.

It could not self-heal: a failed run persists nothing, so the session stayed frozen at 126
items and the window kept starting at the same orphan. There was **no user-facing recovery**
— no command parsing existed, and `clearSession()` was implemented but unreachable.

Underlying cause: `sessions.chat_id` was `unique`, so a Telegram chat had exactly one
immortal session. Unbounded growth is what made truncation necessary in the first place.

## Fix

Roll the session instead of slicing history (migration `0003_session_rollover.sql`):

- idle > `SESSION_IDLE_MINUTES` (120) · `SESSION_MAX_ITEMS` (500) · `/new`
- `getItems()` returns the whole session; no self-imposed cap
- overflow insurance via server-side `contextManagement` compaction at 100k **tokens**
- Langfuse `groupId` is now `chatId:seq`, so conversations are navigable sessions
- `/new`, `/reset`, `/start` handled **before** the agent runs, so recovery works on a
  broken session; the error reply now mentions `/new`

## Measurements that drove the decisions

Replaying the real thread through candidate rules:

```
120-min idle → 4 sessions, largest 42 items / ~6,700 tokens  (1.67% of context)
360-min idle → 2 sessions, largest 111 items / ~14,900 tokens
```

So a 500-item cap is a safety valve, not a working limit, and the 100k compaction threshold
is insurance that should never fire. History composition, for reference: reasoning 42%,
messages 27%, tool results 20%, tool calls 10%.

## Verified

| Case | Result |
|---|---|
| Previously wedged session, 130 items | answers again — no truncation left to orphan the pair |
| Continue within the window | same session, recalled a word from the previous turn |
| Backdated 3h | rolled on `idle`; correctly had no memory of that word, still knew the commitments |
| `item_count` forced to 500 | rolled on `full` |
| `/new` via webhook | session retired with reason `requested`; next message opened seq 2 |
| Langfuse | separate sessions `…:1`, `…:2`, `…:3`, tagged `session:new:idle` / `session:new:full` |
| Production after deploy | webhook turn succeeded, `npm run smoke` passed |

## Deliberately not done

`OpenAIResponsesCompactionSession` clears the underlying session and writes summaries back.
That would destroy the verbatim transcript a future recall tool needs, so overflow is handled
by the request-level `contextManagement` path instead, which leaves stored history intact.
