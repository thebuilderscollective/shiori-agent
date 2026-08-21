# Plan: a conversational commitment agent over Telegram

Status: **decisions locked, build not yet started** — see §13
Written: 2026-07-30 · decisions folded in 2026-07-30
Verified against: `@openai/agents@0.14.1`, `grammy@1.45.1`, Next.js 16.2.12 (the version in this repo)

This plan is written from the interaction scenarios described, plus an inventory of the
code that actually exists in this directory today. It deliberately does not inherit scope
from `PRODUCT.md`, `spike.md`, or any prior slice/ADR work — those were not read.

---

## 1. The thing being built, stated as behaviour

An **agent** — one LLM loop with tools and durable memory — that you talk to in Telegram,
whose job is to help you keep track of what you have committed to.

The defining constraint: **it is not a form and not a flow.** There is no wizard, no
state machine, no "step 1 of 4". The agent is given a goal ("you manage this person's
commitments"), a set of tools, and the conversation so far. Everything else it decides.

### The scenarios that define "done"

| # | You say | It must do |
|---|---------|-----------|
| S1 | "What are my active commitments?" | Call the commitment store, answer in prose with the real rows |
| S2 | "I have a new task, I need to create some videos" | Recognise this as a *new commitment*, not a question. Ask the one or two things it actually needs, then write a row and confirm |
| S3 | "Do I have two 60-minute work blocks? I might need it for that video thing" | Call the calendar, compute real gaps, answer yes/no with actual times — and connect "that video thing" to the commitment from S2 |
| S4 | (three messages in a row, thinking out loud) | Treat them as one thought, not three separate runs |
| S5 | (tomorrow, cold, after a redeploy) "how's the video thing going?" | Still remember. Memory survives process restarts |

### Non-goals for this build

- Multi-user / auth. Single owner, allowlisted Telegram user id.
- Proactive nudges and reminders on a schedule. The seam is noted, the work is not in scope.
- Email/Gmail correlation.
- A rich web UI. There will be a bare dev console, for prompt iteration only.
- Multi-agent handoffs. One agent. See §4.

---

## 2. What exists today

Honest inventory — the useful part is the deployment path, not the code.

```
app/page.tsx          Ping button UI (Tailwind, client component)
app/ping/route.ts     GET -> {"message":"pong"}
app/health/route.ts   GET -> {"status":"ok"}
scripts/start.mjs     production wrapper, forces HOSTNAME=0.0.0.0
scripts/smoke.mjs     Playwright + fetch evidence gate
scripts/prepare-standalone.mjs   copies static assets into .next/standalone
next.config.ts        output: "standalone"
package.json          next 16.2.12, react 19.2.8, typescript 6.0.3, node >=22
```

**What we get to keep:**

- A Next.js 16 App Router service that is **proven deployable to Railway from a local
  directory** (project `shiori-spike`, service `15ab9853-…`, live at
  `shiori-spike-production.up.railway.app`).
- The `HOSTNAME=0.0.0.0` fix in `scripts/start.mjs`. Do not remove this — accepting
  Railway's injected `HOSTNAME` produced a `SUCCESS` deploy that served 502s.
- `npm run check` (tsc + eslint) and the `npm run smoke` evidence-gate pattern.
- Route handlers as the place for server-side work.

**What does not exist at all:**

- No database, no ORM, no migrations.
- No `openai` / `@openai/agents` dependency.
- No Telegram anything.
- No Google / OAuth anything.
- No secrets management beyond Railway env vars.
- No tests other than the smoke script. No eval harness.

So: the transport shell is real, the product is zero. Everything in §5 onward is new code.

---

## 3. Which OpenAI Agents SDK capabilities do the work

This is the question that matters most, so it gets a direct mapping. All of these were
checked against the shipped type declarations in `0.14.1`, not recalled.

| Requirement | SDK capability | The actual call |
|---|---|---|
| Conversational, decides its own next move | The **agent loop** — model chooses tool calls, repeats, then emits text | `run(agent, input, opts)` |
| Tools it invokes on judgment | **`tool()`** with a Zod schema | `tool({ name, description, parameters: z.object({…}), execute })` |
| Remembers across messages *and restarts* | **`session`** run option + the `Session` interface | `run(agent, text, { session: new PgSession(chatId) })` |
| Knows who it's acting for, without the model passing ids | **`context`** (`RunContext`) — typed, invisible to the model | `run(agent, text, { context: { ownerId, tz, now } })` |
| Knows today's date and roughly what's on the plate | **dynamic `instructions`** — a function of `RunContext` | `instructions: (rc) => header(rc) + BASE_PROMPT` |
| ~~"Ask me before you actually do that"~~ | ~~`needsApproval` → `result.interruptions`~~ | **cut from v1** (§13) |
| ~~Pause a run across button taps~~ | ~~`RunState` serialisation~~ | **cut from v1** (§13) |
| Don't let it spin forever | **`maxTurns`** | `run(agent, text, { maxTurns: 16 })` |
| Observability | Built-in tracing, plus OTel export | see §10 |
| Keep it on-topic / safe | **guardrails** (`inputGuardrails`) | deferred, seam exists |
| Split into specialists | **`handoffs`** | **deliberately unused** — see below |

### Three decisions inside this that carry the "not a form" property

**a) Do not set `outputType`.** The `Agent` constructor accepts `outputType` to force
structured output. It is tempting ("return `{reply, commitmentToCreate}`") and it is the
single fastest way to turn this back into a form: it makes the model fill fields instead
of hold a conversation. The agent's final output stays plain text destined for Telegram.
Structure belongs in the *tool arguments*, which the model fills only when it has decided
to act.

**b) One agent, no handoffs.** A "capture agent" / "query agent" / "scheduling agent" split
sounds tidy and reintroduces flow control: something must now decide which agent you're
talking to, and that decision is exactly the routing the LLM is supposed to be doing
implicitly. One agent, one prompt, ~8 well-named tools. Revisit only if the prompt
genuinely can't hold the job.

**c) Arithmetic goes in the tools, not the model.** "Do I have two 60-minute blocks" is a
gap-finding computation over busy intervals with working hours and buffers. The model is
mediocre at that and will confidently produce a wrong window. `find_free_blocks` does the
maths in TypeScript and returns candidate blocks; the model's job is deciding *to ask*, and
explaining the answer.

### One gotcha found in the type declarations

`tool.d.ts` states: *"Zod schemas are not supported without `strict: true`."* Strict mode is
the default, but it forbids optional/`.default()` patterns in places you'd expect them.
Expect to model optional args as `z.string().nullable()` rather than `.optional()`. Budget
an hour of schema friction on the first tool.

---

## 4. Target architecture

One Railway service. The Next.js app stays; the agent lives beside it as a module with
**zero Next.js imports**, so it can be lifted into a separate worker later without a rewrite.

```
Telegram  ──webhook──▶  app/api/telegram/route.ts
                          │  1. verify secret token header
                          │  2. dedupe by update_id
                          │  3. return 200 immediately
                          │  4. after() ──▶ inbox/coalesce ──▶ runTurn()
                          ▼
                     lib/agent/run.ts
                          │  builds context + PgSession, calls run(agent, text)
                          ▼
                  ┌───  Agent loop  ───┐
                  │  instructions      │
                  │  tools ────────────┼──▶ lib/domain/commitments.ts ──▶ Postgres
                  │                    ├──▶ lib/ports/calendar.ts ──▶ fake | Google
                  └────────────────────┘
                          │
                          ▼  reply text ──▶ grammY sendMessage (chunked ≤4096)
```

### File layout

```
lib/
  agent/
    agent.ts            buildAgent() — the Agent instance
    instructions.ts     BASE_PROMPT + dynamic context header
    run.ts              runTurn({chatId, text}) -> string   ← the only entry point
    context.ts          AgentContext type + builder
    session/pg.ts       PgSession implements Session
    tools/
      commitments.ts    list/get/create/update/note
      calendar.ts       list_events, find_free_blocks, (later) create_event
      index.ts
  domain/
    commitments.ts      repository: typed SQL, no LLM awareness
    events.ts           append-only commitment_events log
  ports/
    calendar.ts         CalendarPort interface
    calendar-fake.ts    fixture calendar, used in dev + evals
    calendar-google.ts  real adapter (slice 5)
  db/
    client.ts           Supabase server client (secret key) — server-only
supabase/
  config.toml           supabase link'd to the new project
  migrations/*.sql      supabase db push
  telegram/
    bot.ts              grammY bot + handlers
    render.ts           Telegram-safe formatting + 4096-char chunking
app/
  api/telegram/route.ts   webhook (Node runtime, not edge)
  api/console/route.ts    dev-only: POST {text} -> reply, reuses runTurn()
  console/page.tsx        dev-only chat UI for prompt iteration
  health/route.ts         keep
instrumentation.ts        OTel + Langfuse span processor; boot-time singletons
evals/
  scenarios/*.yaml
  run.ts
```

`lib/agent/**` and `lib/domain/**` must never `import` from `next/*`. That single rule is
what keeps the worker-extraction option open and makes the eval harness possible.

### The one architecture decision worth stating explicitly

**Single Next service vs. Next UI + separate Railway worker.**

Recommend **single service for now**. It is already proven to deploy, Railway runs it
always-on (so there is no serverless timeout to fight), and a second service doubles the
ops surface for no v1 benefit. The `SPIKE-EVIDENCE.md` note about a separate worker becomes
true the moment we add scheduled nudges or expect concurrent long runs — the layout above
makes that a move, not a rewrite.

---

## 5. Data model

Postgres. Times stored as `timestamptz` in UTC; rendered in the owner's timezone.

```sql
-- who
owners(id, telegram_user_id bigint unique, display_name, timezone, created_at)

-- the product
commitments(
  id uuid pk, owner_id, title, why, status,           -- active|paused|done|dropped
  due_at timestamptz null,
  estimated_minutes int null,
  next_step text null,
  created_at, updated_at
)

commitment_events(                                    -- append-only, never updated
  id, commitment_id, at, actor,                       -- 'user' | 'agent'
  kind,                                               -- created|status_changed|rescheduled|noted|…
  payload jsonb, note text
)

-- the conversation (this is what the SDK Session reads/writes)
sessions(id pk, owner_id, chat_id text unique, created_at)
session_items(id bigserial pk, session_id, seq, item jsonb, created_at)

-- transport correctness
telegram_updates(update_id bigint pk, received_at)    -- dedupe
runs(
  id uuid pk, chat_id, status,                        -- running|done|failed
  input text, reply text null,
  trace_id text null, started_at, finished_at, error text null
)                                                     -- no run_state: approvals cut, §13
```

Notes that matter:

- `commitment_events` is not optional polish. Without it, "when did I say this was due?" is
  unanswerable, and the agent has no material for "you've moved this twice already."
- `session_items` stores `AgentInputItem` JSON verbatim. Do not try to normalise it into
  your own message schema — the SDK round-trips reasoning items and function-call items
  that you must preserve byte-for-byte or the model will reject the replay.
- `owner_id` exists from day one even though there is one owner. Retrofitting it is tedious.

**Decided: Supabase**, on a **new project** (not the one `playground/shiori-spike` uses).
That brings the Supabase CLI for migrations (v2.110.0 is already installed), so there is no
migration runner to write — just `supabase/migrations/*.sql` and `supabase db push`.
Server-side access uses `SUPABASE_SECRET_KEY` (`sb_secret_…`) from route handlers only; the
publishable key is never needed because there is no browser-side data access.

Two consequences to hold onto:

- **RLS.** Supabase turns it on by default for tables exposed through the API. Everything
  here is server-side with the secret key, so RLS is bypassed anyway — but leave it enabled
  with no policies rather than disabled, so nothing is ever reachable from the anon key.
- **Pooler vs direct.** Use the pooler URL for the app. `SUPABASE_DATABASE_POOLER_URL` is
  already the shape the sibling project uses for CLI/verifier work; keep that split.

---

## 6. The tool surface

This is the agent's real API. Names and descriptions are written *for the model* — they are
prompt, not documentation.

**Commitments**

| Tool | Args | Returns |
|---|---|---|
| `list_commitments` | `status`, `due_before`, `query` (all nullable) | compact array: id, title, status, due, next_step |
| `get_commitment` | `id` | full row + last 5 events |
| `create_commitment` | `title`, `why`, `due_at`, `estimated_minutes`, `next_step` | created row |
| `update_commitment` | `id` + patch fields | updated row + what changed |
| `add_commitment_note` | `id`, `note` | ack |

**Calendar**

| Tool | Args | Returns |
|---|---|---|
| `list_calendar_events` | `start`, `end` | title, start, end, busy |
| `find_free_blocks` | `duration_minutes`, `count`, `search_start`, `search_end`, `working_hours` | candidate blocks, or `[]` + why |
| ~~`create_calendar_event`~~ | — | **not in v1**: the OAuth client holds read-only + freebusy scopes only (§9), and approvals are cut (§13) |

### Rules for every tool

1. **No `ownerId` / `chatId` parameters.** Those come from `runContext.context`. A tool arg
   the model can get wrong is a tool arg the model *will* get wrong.
2. **Return compact, model-shaped JSON.** Not raw Google API responses. Every wasted field
   is tokens on every subsequent turn.
3. **Never throw for expected failures.** Return `{ ok: false, reason: "no commitment with
   that id; call list_commitments first" }`. A thrown error ends the turn; a returned string
   lets the model recover in the same turn. Use `errorFunction` for the unexpected ones.
4. **Absolute ISO times in and out.** The model resolves "next Tuesday" using the date in
   its instructions and must always echo the resolved date back to you in prose, so a
   misread is caught immediately.
5. **Writes carry an idempotency key** derived from `(run_id, tool_call_id)` so a retried
   update after a crash doesn't create a duplicate commitment.

### Worked trace of S2/S3 — what "not a form" looks like

```
you  "I have another task, I need to create some videos"
     → no tool call. asks: "What are the videos for, and is there a date
       attached?"                                      (one question, not four)
you  "for the workshop, need them by next Friday"
     → create_commitment{title:"Create workshop videos", why:"workshop",
       due_at:"2026-08-07T…"}                          (fills the rest as null)
     → "Noted — workshop videos, due Fri 7 Aug. Want me to check if you
       have time for it?"
you  "do I have two 60 minute blocks?"
     → find_free_blocks{duration_minutes:60, count:2,
       search_start:now, search_end:"2026-08-07"}
     → "Yes — Mon 3rd 14:00–15:00 and Wed 5th 09:00–10:00. Want them held?"
```

Note what did *not* happen: no field-by-field interrogation, no "reply 1 to confirm", and
the model chose to offer the calendar check without being asked. That behaviour comes from
the prompt in §7, and it is the thing the evals in §10 protect.

---

## 7. The instructions

The prompt is the product here. Draft, to be iterated against the eval set:

```
You manage <owner>'s commitments. A commitment is anything they have taken on
that has to happen — a deliverable, a promise to someone, a recurring
obligation. Your job is to keep an accurate picture of those and help them
see whether the picture is realistic.

You are talking in Telegram. Write like a sharp colleague texting: short,
plain, specific. No headers, no tables, no numbered menus, rarely more than
120 words.

How to work:
- The commitment store is the truth. Never state a commitment, date, or
  calendar slot from memory — read it with a tool first.
- When they describe something new, create it. Don't interview them. Ask at
  most one or two questions, and only for things you genuinely cannot
  proceed without. A rough commitment now beats a perfect one after six
  questions; details can be filled in later.
- Always resolve relative dates against today's date and say the absolute
  date back to them, so a misunderstanding surfaces immediately.
- Before agreeing that something fits, check the calendar. Capacity claims
  need evidence.
- If they refer to something vaguely ("that video thing"), find it in the
  store. Ask which one only if genuinely ambiguous.
- If they contradict something on record, say so plainly and ask which wins.
- You are allowed to push back. If they are taking on a fifth thing due
  this week, say that.

Never invent a calendar event, a commitment, or a date.
```

Prepended dynamically each turn, from `RunContext`:

```
Today is Thursday 30 July 2026, 14:05 Asia/Kolkata.
Active commitments (6): Workshop videos (due Fri 7 Aug) · … 
```

That header costs ~150 tokens and removes a `list_commitments` round trip from most turns
while keeping the tool available for detail. Cap it at ~10 commitments, titles and dues
only — if it grows past that, drop it and let the tool do the work.

---

## 8. Telegram transport — the parts that actually bite

grammY (`webhookCallback(bot, 'std/http')`) into `app/api/telegram/route.ts`, Node runtime.
Four problems that must be solved in slice 1, because retrofitting them means corrupted
conversation history.

**a) The webhook is public.** Anyone who finds the URL can talk to your agent and spend
your tokens. Two gates: set a `secret_token` when registering the webhook and reject any
request whose `X-Telegram-Bot-Api-Secret-Token` header doesn't match, *and* allowlist your
own `from.id`. Reply nothing to strangers.

**b) Telegram retries.** It expects a 2xx quickly and re-delivers the update if it doesn't
get one. Agent turns take 5–40 seconds. So: validate, record the `update_id`, return 200,
and do the work in `after()` from `next/server`. `telegram_updates` as a primary-key insert
with `ON CONFLICT DO NOTHING` is the dedupe — if the row already existed, drop the update.
Without this, one slow turn becomes three duplicate commitments.

> Worth a 30-minute check before committing to it: confirm `after()` work really completes
> on the standalone server under Railway. If it doesn't, the fallback is an `inbox` table
> plus a small poll loop started from `instrumentation.ts` — more moving parts, but it also
> gives you crash recovery for free.

**c) Multiple messages in a row.** Explicitly one of the scenarios. Two fixes, both needed:
*serialise* per chat (an in-process `Map<chatId, Promise>` mutex — correct while there is
one replica; needs a DB lock if you ever scale out), and *coalesce* — after a message
arrives, wait ~1.2s; if more arrive, concatenate them into one input. Three messages become
one turn, which is both cheaper and what the person actually meant.

**d) Output shaping.** Telegram caps messages at 4096 characters and its MarkdownV2 parser
rejects unescaped `_ * [ ]` etc. — a model that writes `**bold**` will produce a send
failure, not a formatting glitch. Send as plain text, chunk long replies, and emit
`sendChatAction('typing')` while the run is in flight so a 20-second wait doesn't look
broken.

---

## 9. Calendar

**Good news from the credential copy: this is already solved.** The inherited `.env.local`
carries a working `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET`,
`GOOGLE_OWNER_EMAIL`, and a `GOOGLE_TOKEN_ENCRYPTION_KEY`, and the sibling project's
`.env.example` documents that the consent screen is already configured for exactly the scopes
we want:

```
openid · email
https://www.googleapis.com/auth/calendar.events.readonly
https://www.googleapis.com/auth/calendar.freebusy
```

So the sensitive-scope verification question is **answered, not a risk** — someone already
walked that path. Two things still to do: register
`https://shiori-simplified-production.up.railway.app/api/google-calendar/callback` as an
additional authorized redirect URI, and run the owner consent flow once to mint a refresh
token into the new Supabase project.

Note the scopes are **read-only plus freebusy**. There is no calendar-write scope, which
means `create_calendar_event` is out of v1 by construction — consistent with the
no-approvals decision. Availability answers come from `freebusy`, which is the right endpoint
anyway: less data, and no permission to read event contents.

**Still: `CalendarPort` first, fixtures behind it.**

```ts
interface CalendarPort {
  listEvents(range: {start: Date; end: Date}): Promise<BusyInterval[]>
  createEvent?(e: NewEvent): Promise<CalendarEvent>
}
```

- `calendar-fake.ts` reads a JSON fixture — a realistic week with meetings, a lunch, a
  blocked afternoon. Used in dev and in every eval, forever, because deterministic
  availability is the only way to write an assertion about `find_free_blocks`.
- `calendar-google.ts` arrives in slice 5 and changes nothing else.

The fixture stays even after the real adapter lands, because deterministic availability is the
only way to write a stable assertion about `find_free_blocks`.

---

## 10. Observability and evals

**Tracing.** The SDK traces runs natively. Export to Langfuse — the JS path is
`@langfuse/tracing` + `@langfuse/otel` + `@opentelemetry/sdk-node`, with a
`LangfuseSpanProcessor` registered in `instrumentation.ts` (the file Next.js loads before
anything else). Stamp every trace with the `chat_id` as session id and the `run_id`, so a
Telegram conversation reads as one session in Langfuse.

> Open question, ~30 minutes: whether `@openai/agents` emits OTel spans that
> `LangfuseSpanProcessor` picks up directly, or whether it needs a small trace-processor
> bridge from the SDK's own tracing into OTel. Both are cheap; find out which before slice 0
> is called done.

**Evals — this is not optional here.** There is no flow to test. Correctness is entirely
behavioural, and the only way to change the prompt without silently breaking S2 is a
scripted transcript suite.

`evals/scenarios/*.yaml`: a list of user turns, run against the fake calendar and a seeded
database. Assert on three things, in order of how much they matter:

1. **Database end state** — after S2's transcript, exactly one active commitment exists with
   a `due_at` of 2026-08-07. This is the real assertion.
2. **Tools called** — did it call `find_free_blocks` at all? Did it call
   `create_commitment` on a *question*, which would be the classic over-eager failure?
3. **Reply quality** — an LLM judge on tone and on the specific traps. Never assert exact
   wording.

Ten scenarios is enough, and they should be adversarial: an ambiguous date, a calendar with
genuinely no free blocks, a duplicate-sounding commitment, a user contradicting a stored
due date, a flat out-of-scope request, and one message that is three messages.

`npm run evals` locally; push results to a Langfuse dataset so prompt versions are
comparable.

**Cost.** Instructions + commitment header + replayed history go up the wire every turn.
Watch the token count per turn in Langfuse from the first day; if history growth becomes the
cost driver, `getItems(limit)` in `PgSession` or a compaction session is the lever.

---

## 11. Build plan

Vertical slices, each independently shippable and each with an evidence gate in the style
of `SPIKE-EVIDENCE.md`. Estimates assume one person working.

### Slice 0 — Rails · ~half a day
New Supabase project linked (`supabase link`), first migration pushed; `lib/db/client.ts`;
`instrumentation.ts` with Langfuse OTel; `@openai/agents` + `zod@^4` installed and a "hello,
one tool" agent proven to run inside a Next route handler, deployed to the
**`shiori-simplified`** Railway service with env vars set and a domain generated.
**Done when:** a deployed route calls a trivial tool and the trace appears in Langfuse.
**Risk retired:** does the Agents SDK survive the Next standalone build. Find out now, not
in slice 3.

### Slice 1 — The loop, with real memory · ~1.5 days
Telegram bot registered, webhook + secret token + allowlist, `update_id` dedupe, fast-ack via
`after()`, per-chat mutex, 1.2s coalescing, `PgSession` implementing all five `Session`
methods, typing indicator, 4096-char chunking. Plus the dev console page — worth the two
hours immediately, because iterating a prompt through Telegram round-trips is miserable.
**Zero domain tools yet.**
**Done when:** tell it your dog's name, `railway redeploy`, ask what your dog is called,
get the right answer. Then send three messages fast and confirm one run in Langfuse.

### Slice 2 — Commitments, read side · ~1 day
Schema, repository, `list_commitments` / `get_commitment`, the dynamic instruction header,
seeded fixture data.
**Done when:** S1 works against real rows, and the trace shows the tool call.

### Slice 3 — Commitments, write side · ~1.5 days
`create_commitment`, `update_commitment`, `add_commitment_note`, `commitment_events`,
idempotency keys. This is where the prompt gets its real work: "capture, don't interview."
**Done when:** S2 works — and the eval confirms it does *not* create a commitment when you
ask a question.

### Slice 4 — Calendar, fake · ~1 day
`CalendarPort`, fixture adapter, `list_calendar_events`, and `find_free_blocks` with the gap
arithmetic (working hours, buffers, minimum block) in TypeScript.
**Done when:** S3 works, including the case where there is no room and it says so.

### Slice 5 — Calendar, real · ~1 day
Google adapter over `freebusy`, AES-256-GCM refresh-token storage in Supabase (the key is
already in `.env.local`), one-time owner consent route, reconnect path when the token is
revoked. Much cheaper than originally scoped because the OAuth client and consent screen
already exist — see §9.
**Done when:** the same S3 transcript passes against your actual calendar.

### ~~Slice 6 — Approvals~~ — **cut.** No HITL in v1, per §13.

### Slice 6 — Evals as a gate · ~1 day, but start collecting scenarios from slice 2
Harness, ten scenarios, Langfuse dataset, `npm run evals` wired into `npm run check`. Run the
set across `effort: low` / `medium` and against `gpt-5.6-terra` once, so the model and effort
choice is a measurement rather than a preference.

**Roughly 5–6 working days to a genuinely useful agent (slices 0–4), plus ~2 to harden** —
down from the original estimate because approvals are cut and Google OAuth turned out to be
already done.

The eval harness will feel like the slice you can skip. It is the one that lets you keep
editing the prompt — and re-tuning `reasoning.effort` — in month two without breaking S2.

---

## 12. Open questions and cheap spikes

Ordered by how much damage a wrong guess does.

| # | Question | Cost to answer | Why it matters |
|---|---|---|---|
| 1 | Does `@openai/agents` run cleanly inside the Next 16 standalone build on Railway? | 2h | Wrong answer changes the whole topology (Next + worker instead of one service). Slice 0. |
| 2 | Does `after()` reliably finish long work on the standalone server here? | 30m | Wrong answer means the inbox-table design instead. Slice 1. |
| 3 | Does `LangfuseSpanProcessor` see the SDK's spans, or is a bridge needed? | 30m | Only affects how observability is wired, but you want it before you're debugging blind. |
| 4 | **Is `effort: low` enough?** Does the agent call `find_free_blocks` unprompted, and avoid interrogating on a vague input | 2h, in slice 3 | Two dials if not — raise effort, or step up to `gpt-5.6-terra`. Both are one env var. Find out at slice 3, not slice 6. |
| 5 | Zod-4 strict-mode friction on nullable tool args | 1h | Annoying, not structural. First tool. |
| 6 | Cost per turn at real history lengths | measure in slice 2 | Decides whether compaction is slice 3 or month three. |

**Answered, no longer open:** Google sensitive-scope verification (already done for this
OAuth client — §9), and the `RunState`-resume-context problem (approvals are cut — §13).

---

## 13. Decisions — locked 2026-07-30

| Decision | Locked value | Status |
|---|---|---|
| Database | **Supabase**, new project `shiori-simplified` (`cycmbavpasfzpmacduqq`, `ap-southeast-1`) | created, linked, connection verified |
| Migrations | Supabase CLI (`supabase/migrations/*.sql`), CLI v2.110.0 is installed | ready |
| Model | **`gpt-5.4-mini`** @ `reasoning.effort: low`, via `OPENAI_MODEL` / `OPENAI_REASONING_EFFORT` | set in `.env.local`; verified live |
| Approvals / HITL | **none in v1** — no `needsApproval` anywhere | ready |
| Railway | same project `shiori-spike`, new service **`shiori-simplified`** (`2e11152c-b03b-4879-9b05-cd4f4abccd26`) | created, linked, domain live |
| Public URL | `https://shiori-simplified-production.up.railway.app` (port 8080, `ACTIVE`) | serves 404 until slice 0 deploys |
| Credentials | copied from `playground/shiori-spike/.env.local` → local `.env.local` (mode 0600, gitignored) | ready |
| Timezone | `Asia/Singapore` (inherited) | ready |

### Consequences of "no approvals"

Slice 6 collapses. `needsApproval`, `result.interruptions`, `RunState` serialisation, the
`runs.run_state` column, and the Telegram inline-keyboard plumbing all come out of v1. That
removes roughly a day and the trickiest resume-context bug in the plan — the `RunState`
serialisation gotcha simply never arises.

What replaces it: **the agent confirms in prose, then acts.** "Noted — workshop videos, due
Fri 7 Aug." Not "Reply YES to confirm." This is the more agent-like behaviour anyway, which
is why it was the recommendation. Since there are no calendar writes in v1 either (see §9),
nothing irreversible happens without a sentence about it afterwards, and `commitment_events`
makes every change auditable and undoable by asking.

Keep `runs` as a table — it is still the dedupe/idempotency/trace anchor — just drop the
`run_state` column.

### Why `gpt-5.4-mini`, and the trap in configuring it

A reasoning model was the requirement; cheapest-that-can-actually-do-the-job was the
constraint. Prices per 1M tokens, on this key:

| Model | Input | Output | Fit |
|---|---|---|---|
| `gpt-5.6-terra` | $2.50 | — | overkill for v1 |
| **`gpt-5.4-mini`** | **$0.75** | **$4.50** | **chosen** |
| `gpt-5.4-nano` | $0.20 | $1.25 | rejected — see below |

`gpt-5.4-nano` is cheaper still, and it was rejected deliberately: OpenAI positions the nano
tier for "classification, data extraction, ranking, and **sub-agents**." This agent is the
opposite of a sub-agent — it is the primary orchestrating loop, choosing among ~8 tools
across growing multi-turn context, which is exactly where nano tiers fall down. Saving
$0.55/1M on the one component whose judgment *is* the product is a bad trade. `gpt-5.4-mini`
gives a 400k context window and 128k max output, which also means history growth stops being
an early concern.

**The trap:** `reasoning.effort` defaults to **`none`** on this model family. Left unset,
you get a *non-reasoning* model wearing a reasoning model's name — precisely the thing to
avoid. It must be set explicitly. Hence `OPENAI_REASONING_EFFORT=low`, which the agent must
pass through as `modelSettings: { reasoning: { effort } }`. `low` is the starting point
because Telegram wants sub-10-second replies; the tools do the arithmetic, so the model
doesn't need a deep budget to answer well.

Verified live before locking it in: `gpt-5.4-mini` at `effort: low`, given one tool and an
availability question, returned a `reasoning` output item (52 reasoning tokens) *and* the
correct `function_call`. See `SETUP-EVIDENCE.md`.

### Provisioning — done

No blockers remain. Everything above is created and verified; see `SETUP-EVIDENCE.md` for
ids, timestamps, and the two checks that were actually run (`supabase migration list
--linked` returning an empty migration set, and a 200 from the REST endpoint).

Worth knowing: the old Supabase values in `.env.local` were **commented out**, not left
live. They pointed at the sibling `playground/shiori-spike` database, and the first
`supabase db push` would otherwise have migrated someone else's schema.

The only deferred item is Google, and it isn't needed until slice 5: add the
`shiori-simplified` callback URL to the OAuth client's authorized redirect URIs, and run
owner consent once against the new database.

---

## 14. The failure mode to watch for

Every one of these builds drifts the same way. Something goes wrong in a conversation, and
the fix is a rule in the prompt. Twenty rules later, the prompt is a decision tree written
in English, the agent stops improvising, and you have built the form you didn't want — only
now it is a form you can't read the control flow of.

The discipline that prevents it: when a turn goes wrong, first ask whether a **tool** was
missing, badly named, or returned a shape the model couldn't use. Most bad turns are bad
tool surfaces, not missing instructions. Fix the tools; keep the prompt about goals and
judgment. The evals are what tell you whether a prompt edit actually helped or just moved
the failure somewhere you weren't looking.
