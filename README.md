# Shiori — commitment agent

A conversational agent you talk to in Telegram that keeps track of what you've committed to.
Built on the **OpenAI Agents SDK for TypeScript**, deployed on Railway, backed by Supabase.

It is an agent, not a form. There is no wizard and no state machine: the model is given a
goal, a set of tools, and the conversation so far, and decides what to do next.

**Bot:** [@shiori_shared_bot](https://t.me/shiori_shared_bot) ·
**Service:** <https://shiori-simplified-production.up.railway.app>

## What it does

| You say | It does |
|---|---|
| "What are my active commitments?" | Reads the store, answers in prose |
| "I need to create some videos" | Recognises a new commitment, records it, asks at most one or two follow-ups |
| "for the workshop, by next Friday" | Updates the same commitment, resolves the relative date, states the absolute one back |
| "Do I have two 60-minute blocks?" | Computes real calendar gaps and answers with actual times |
| three messages in a row | Treats the burst as one turn |
| tomorrow, after a redeploy | Still remembers — history lives in Postgres |
| `/new` | Starts a fresh conversation. Commitments are untouched. |

## Architecture

```
Telegram ──webhook──▶ app/api/telegram/route.ts
                        │ verify secret · allowlist owner · dedupe update_id · ack 200
                        ▼
                   lib/telegram/handle.ts     coalesce 1.4s · serialise per chat
                        ▼
                   lib/agent/run.ts           runTurn() — the only entry point
                        ▼
              ┌─── Agents SDK loop ───┐
              │ dynamic instructions  │
              │ 7 function tools ─────┼──▶ lib/domain/commitments.ts ──▶ Supabase
              │ PgSession (memory)    ├──▶ lib/ports/calendar.ts
              └───────────────────────┘
```

`lib/agent/**` and `lib/domain/**` never import from `next/*`, so the agent core can move to
a separate worker later and the same `runTurn()` is callable from tests.

### The tools the model can reach

`list_commitments` · `get_commitment` · `create_commitment` · `update_commitment` ·
`add_commitment_note` · `list_calendar_events` · `find_free_blocks`

Interval arithmetic lives in `find_free_blocks`, not in the model.

## Requirements

Node ≥ 22, npm, and a `.env.local` (see `AGENTS.md` for the variable list). The Supabase CLI
is needed only for migrations.

## Run locally

```sh
npm install
npm run dev
```

- <http://localhost:3000/console> — chat with the agent in the browser. Same `runTurn()` as
  the webhook, so it's the fastest way to iterate on the prompt. Disabled in production.
- `npm run try "message" "follow-up"` — drive a multi-turn conversation from the terminal.

## Verify

```sh
BASE_URL=http://localhost:3000 npm run smoke               # free, no side effects
BASE_URL=http://localhost:3000 AGENT_SMOKE=1 npm run smoke # + one real agent turn
```

The smoke script checks `/health`, the landing page, and that `/api/telegram` rejects both a
missing and a wrong secret token. It exits non-zero on any failure.

## Dashboard

`/dashboard` — a read-only weekly view built entirely from what the agent already stores:
`commitments`, the append-only `commitment_events` log, and `runs`. Week navigation via
`?week=-1`. There are two ways in:

**Password** — a login form, argon2id-verified, 12-hour signed session cookie. With nothing
configured it falls back to the built-in default **`demo-123`**, so a fresh deploy is usable
straight away. That default is published in `lib/dashboard/auth.ts`, so it keeps nobody out;
the landing page, the login screen and the dashboard all say so while it is in force.

```sh
npm run dashboard:password    # prompts with echo off, offers to push to Railway
```

**Token link** — convenient for a bookmark or a script; the secret appears in the URL once,
then moves to a cookie:

```sh
grep DASHBOARD_TOKEN .env.local
# → https://…/dashboard?key=<token>
```

Either is sufficient. With neither configured the route 404s.

It reports the week's outcome, the activity log, all-time counts, overdue commitments, and
the full ledger. The "Evidence" panel deliberately stays empty until the data can support a
claim — reschedule counts, overdue items, and due-date clustering are derived; nothing is
inferred beyond counting.

## Google Calendar

Connect from the dashboard: **Connect Google Calendar** → consent → back to the dashboard.
Only the account in `GOOGLE_OWNER_EMAIL` is accepted; any other Google account is rejected at
the callback.

The refresh token is encrypted at rest with AES-256-GCM (`GOOGLE_TOKEN_ENCRYPTION_KEY`, with
a `key_version` column so the key can be rotated). Access tokens are minted on demand and
cached in memory only. If Google ever returns `invalid_grant` or a 401, the connection is
marked revoked and the dashboard asks you to reconnect rather than the agent failing quietly.

Events are read via `events.list` so titles are available. Skipped when computing busy time:
cancelled events, events marked "free", invitations you declined, and **all-day events** —
treating a birthday or an out-of-office marker as busy would wipe out whole days of real
availability.

The registered redirect URI must be exactly:

```
https://shiori-simplified-production.up.railway.app/api/google-calendar/callback
http://localhost:3000/api/google-calendar/callback        # for local dev
```

## Conversations and sessions

A conversation rolls over into a new session when it has been idle for 2 hours
(`SESSION_IDLE_MINUTES`), reaches 500 items (`SESSION_MAX_ITEMS`), or you send `/new`.
History is **never truncated** — rolling instead of slicing is what keeps a tool call and
its result together.

Rolling over is not amnesia: commitments live in their own tables and are re-injected into
the prompt every turn, so a fresh session still knows everything you've committed to. Only
the conversational thread resets.

`/new` is also the recovery path — commands are handled before the agent runs, so it works
even if a conversation ends up in a state the model rejects.

## Observability and prompts

Both run through Langfuse (project `shiori-simplified`).

- **Traces**: one trace per turn (`commitment-turn`), grouped into a session per chat, with
  the model, tokens, cost, every tool call, and the prompt version on each generation.
- **Prompts**: the system prompt is managed in Langfuse as `shiori-commitment-agent`
  (label `production`), so it can be edited without a deploy. `lib/observability/prompt.ts`
  holds the same text as an in-code fallback — if Langfuse is unreachable the bot keeps
  answering on the code version, and the trace is tagged `prompt:fallback`.

```sh
node --env-file=.env.local scripts/upload-prompt.mjs --check   # has the registry drifted?
node --env-file=.env.local scripts/upload-prompt.mjs           # publish the code version
```

## Database

```sh
supabase migration new <name>
npm run db:push
```

## Deploy

```sh
npm run check
railway up --detach --service shiori-simplified
npm run webhook -- https://shiori-simplified-production.up.railway.app
npm run webhook -- --info      # confirm, and check last_error_message is null
```

`scripts/start.mjs` forces `HOSTNAME=0.0.0.0`. Do not remove it: Railway injects the
container hostname, the standalone server then binds to that one interface, and the public
edge returns 502 on an otherwise successful deploy.

## Known limits

- **`CALENDAR_MODE` is `google` or `fake`.** On `google`, if there is no live connection the
  agent says it cannot see your calendar — it never falls back to sample data, because
  presenting an invented week as real availability is the worst thing it could do. On `fake`
  it uses a sample week and discloses that.
- **Calendar access is read-only and cannot write.** Scopes are `calendar.events.readonly`
  and `calendar.freebusy` only; there is no create-event tool.
- **Single replica.** Per-chat serialisation is in-process. Scaling out needs a database lock.
- **A redeploy mid-turn loses that turn.** The message is already acked, so Telegram won't
  retry it.
- **The dashboard is read-only**, behind either a password or a token link. Login attempts
  are rate-limited (10 per 15 minutes per IP) with a constant delay on top of argon2's cost.
- **The default password is `demo-123` and is public.** Until `npm run dashboard:password` is
  run, anyone who finds the URL can read the commitment record. The UI warns about this in
  three places rather than hiding it.
- **No pattern inference.** The dashboard states only what the rows support. Anything
  needing check-in times or a "definition of done" is absent, because we don't record those.
