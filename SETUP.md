# Shiori — participant setup

> Replace `shiori-simplified-participant-20260731.zip` and the folder name `shiori-simplified`
> below with whatever you actually hand out.

## Before the prompt

1. Unzip `shiori-simplified-participant-20260731.zip`.
2. Open Codex / ChatGPT desktop app.
3. Go to Projects.
4. Create a new local project.
5. Add the unzipped `shiori-simplified` folder as the project folder.
6. Make that folder the primary working directory if Codex asks.
7. Start a new chat inside that project.
8. Paste one of the setup prompts below.

There are 2 prompt options: one with Computer Use (no terminal required) and one without
(terminal). With Computer Use you also grant Codex computer-use permissions, and it can open
tabs, folders and files for you.

### What you will end up with

- A Telegram-style agent that manages your commitments, reachable in the browser at
  `http://localhost:3000/console`.
- A read-only weekly dashboard at `http://localhost:3000/dashboard`.
- Your own Supabase database holding the commitments.

### Things worth knowing before you start

- **Node.js 24.7 or newer is required**, not just 24. The dashboard login uses
  `crypto.argon2Sync`, which does not exist in earlier versions, and the app will fail to
  start without it.
- **The bot cannot reach `localhost` from Telegram.** Telegram delivers messages by calling a
  public URL, and this app has no polling mode. For local setup you talk to the agent at
  `/console`, which is the same agent through the same code path. Telegram itself only works
  once the app is deployed somewhere public (or exposed through a tunnel).
- **Your database password must be letters and numbers only.** It goes inside a connection
  URL, and a `$` in it gets destroyed by environment-variable expansion before the app ever
  sees it. This is the single most common way this setup fails.

---

# Prompt option 1 — with Computer Use

```
Help me set up the Shiori workshop app using Codex and Computer Use.

Context:
- I have downloaded shiori-simplified-participant-20260731.zip.
- I need to create/open a Codex local project for the unzipped shiori-simplified folder.
- Do not use Docker.
- Do not use the Supabase CLI. I will run the migration SQL in the Supabase web portal.
- I need to create my own Supabase cloud project in the Supabase web portal.
- Google Calendar and Langfuse are both optional. Skip them for first boot.
- Be careful with secrets. Do not ask me to paste secrets into chat. When credentials are
  needed, ask me to type or paste them directly into .env.local, the Supabase portal,
  Telegram, or the terminal.

Please use Computer Use where helpful to guide browser/app setup.

Steps:

1. Find shiori-simplified-participant-20260731.zip and unzip it.

2. In Codex / ChatGPT desktop app, create a local project:
   - Open Projects.
   - Create a new local project.
   - Add the unzipped shiori-simplified folder.
   - Make it the primary working directory if asked.
   - Start a new chat inside that project.

3. Confirm the terminal is in the unzipped shiori-simplified folder.

4. Check Node and npm:

   node -v
   npm -v

   Required:
   - Node.js 24.7 or newer. Not just 24 — this app uses crypto.argon2Sync, which was
     added in 24.7, and it will not start without it. If my version is lower, help me
     upgrade before going any further.
   - npm 11+

5. Use the browser to help me create a Supabase cloud project:
   - Go to https://supabase.com/dashboard
   - Create a new project
   - Choose organization, project name, and region
   - For the database password, generate one made ONLY of letters and numbers.
     Tell me to save it somewhere safe. Do not use punctuation: a $ in the password
     is silently destroyed by environment-variable expansion, and @ : / ? break the
     connection URL.
   - Wait for provisioning to finish

6. Apply database migrations:
   - In Supabase, open the SQL Editor
   - In the local project, open the supabase/migrations folder
   - There are two files. Run them in this order, each one fully before the next:
       0001_init.sql
       0002_google_credentials.sql
   - Confirm afterwards that the Table Editor shows the tables: owners, commitments,
     commitment_events, sessions, session_items, telegram_updates, runs,
     google_credentials

7. Get the database connection string from the Supabase portal:
   - Open your project, click Connect in the top bar
   - Choose Session pooler and copy the URI
   - It looks like:
     postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres
   - Replace [YOUR-PASSWORD] with the database password from step 5
   - Important: this app connects straight to Postgres. It does NOT use the REST API
     URL and it does NOT use an anon, publishable, service_role or sb_secret key.
     If you find yourself copying something that starts with https:// or sb_, that is
     the wrong value.
   - Copy the host exactly as the portal shows it. Do not guess between aws-0 and
     aws-1: both resolve in DNS but only one hosts my project, and the wrong one
     fails with "tenant or user not found".

8. Set up Telegram (optional for first boot, but do it if I want the bot):
   - If I already have a bot token from a previous setup, I can reuse it.
   - Otherwise, open Telegram and message @BotFather.
   - Create a bot with /newbot.
   - Copy the bot token.
   - Message my bot once from my own Telegram account.
   - Get my numeric Telegram user ID with:

     curl "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/getUpdates"

   - Look for message.from.id. It is a number, not my @username.
   - If getUpdates is empty for an old bot, a webhook is swallowing the updates.
     Either create a fresh bot or run:

     curl "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/deleteWebhook"

     Then message the bot again and rerun getUpdates.
   - Tell me clearly that Telegram will NOT work against localhost: Telegram delivers
     messages by calling a public URL and this app has no polling mode. Locally I use
     the browser console at /console instead, which is the same agent.
   - If I am skipping Telegram entirely, put any placeholder in TELEGRAM_BOT_TOKEN and
     1 in TELEGRAM_OWNER_USER_ID so the app can start.

9. Install dependencies:

   npm ci

10. Create the local env file:

   cp .env.example .env.local

11. Read .env.example — it is fully annotated and explains every key. Then help me fill
    .env.local directly on my computer.

    Generate these four random secrets yourself and write them straight into the file:

      TELEGRAM_WEBHOOK_SECRET       openssl rand -hex 32
      DASHBOARD_SESSION_SECRET      openssl rand -base64 32
      DASHBOARD_TOKEN               openssl rand -hex 20
      GOOGLE_TOKEN_ENCRYPTION_KEY   openssl rand -base64 32

    Ask me for these four, and do not echo them back into the chat:

      SUPABASE_DATABASE_POOLER_URL  the connection string from step 7
      OPENAI_API_KEY                from https://platform.openai.com/api-keys
      TELEGRAM_BOT_TOKEN            from step 8
      TELEGRAM_OWNER_USER_ID        from step 8

    Leave the GOOGLE_* and LANGFUSE_* values blank for now, and leave
    CALENDAR_MODE=fake.

    Before moving on, check the file for any value containing a $ and warn me. Next.js
    expands $VAR when it reads .env.local, so such a value will arrive mangled and the
    failure will look like a wrong password or a bad connection string.

12. Start the app:

   npm run dev

13. Open http://localhost:3000 and check three things:
    - The landing page loads and offers the dashboard and the bot.
    - http://localhost:3000/console lets me talk to the agent. Try:
        "what are my active commitments?"
        "I need to record a talk outline by next Friday"
        "do I have two 60-minute blocks for it?"
    - http://localhost:3000/dashboard asks for a password. The default is demo-123.
      Tell me that this default is published in the source code and protects nothing,
      and that I can set my own at any time with:

        npm run dashboard:password

If something fails:
- Read the exact error before acting.
- Do not guess.
- Check .env.local for missing values, and for any value containing a $.
- Do not run Docker.
- Do not run the Supabase CLI.
- "tenant or user not found" means the pooler host or the project ref in
  SUPABASE_DATABASE_POOLER_URL is wrong. Re-copy it from the Supabase Connect dialog.
- "password authentication failed" usually means the database password in the URL has
  punctuation in it. Reset it in the Supabase portal to letters and numbers only.
- If the dashboard says a table does not exist, the migrations were not applied, or were
  applied out of order. Re-run them from the SQL Editor, 0001 before 0002.
```

---

# Prompt option 2 — terminal only, no Computer Use

```
Help me set up the Shiori workshop app in this Codex project.

Context:
- The project folder is the unzipped shiori-simplified folder.
- Do not use Docker.
- Do not use the Supabase CLI. I will run the migration SQL in the Supabase web portal.
- I need to create my own Supabase cloud project in the Supabase web portal.
- Google Calendar and Langfuse are both optional. Skip them for first boot.
- Do not ask me to paste secrets into chat. Have me type them straight into .env.local.

Steps to guide me through:

1. Confirm I am in the shiori-simplified project folder.

2. Check Node and npm:

   node -v
   npm -v

   Required:
   - Node.js 24.7 or newer. Not just 24 — this app uses crypto.argon2Sync, added in
     24.7, and will not start without it. If my version is lower, help me upgrade first.
   - npm 11+

3. Help me create a Supabase cloud project:
   - Go to https://supabase.com/dashboard
   - Create a new project
   - Choose organization, project name, and region
   - For the database password, use ONLY letters and numbers, and tell me to save it.
     Punctuation breaks this setup: $ is eaten by environment-variable expansion, and
     @ : / ? break the connection URL.
   - Wait for provisioning

4. Help me apply the database migrations:
   - Open the Supabase SQL Editor
   - Open the local folder supabase/migrations
   - Run the two files in order, each fully before the next:
       0001_init.sql
       0002_google_credentials.sql
   - Confirm the Table Editor then shows: owners, commitments, commitment_events,
     sessions, session_items, telegram_updates, runs, google_credentials

5. Help me get the database connection string:
   - Supabase project → Connect (top bar) → Session pooler → URI
   - Substitute my database password for [YOUR-PASSWORD]
   - This app connects directly to Postgres. It does NOT use the REST API URL and it
     does NOT use an anon, publishable, service_role or sb_secret key. Anything
     starting with https:// or sb_ is the wrong value here.
   - Copy the host exactly; do not guess between aws-0 and aws-1.

6. Help me set up Telegram (optional for first boot):
   - I can reuse an existing bot if I already have the token
   - Otherwise create one with Telegram @BotFather using /newbot
   - Message the bot once from my own account
   - Find my numeric id:

     curl "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/getUpdates"

     and read message.from.id
   - If an old bot has a webhook and getUpdates is empty, either create a fresh bot or
     run deleteWebhook, then message it again
   - Tell me plainly that Telegram cannot reach localhost — it calls a public URL and
     this app has no polling mode. Locally I use http://localhost:3000/console, which
     is the same agent through the same code.
   - If I skip Telegram, put any placeholder in TELEGRAM_BOT_TOKEN and 1 in
     TELEGRAM_OWNER_USER_ID so the app can start.

7. Run:

   npm ci
   cp .env.example .env.local

8. Read .env.example — it is annotated with what every key is for — then help me fill
   .env.local.

   Generate these four yourself and write them into the file:

     TELEGRAM_WEBHOOK_SECRET       openssl rand -hex 32
     DASHBOARD_SESSION_SECRET      openssl rand -base64 32
     DASHBOARD_TOKEN               openssl rand -hex 20
     GOOGLE_TOKEN_ENCRYPTION_KEY   openssl rand -base64 32

   Ask me for these four:

     SUPABASE_DATABASE_POOLER_URL  from step 5
     OPENAI_API_KEY                from https://platform.openai.com/api-keys
     TELEGRAM_BOT_TOKEN            from step 6
     TELEGRAM_OWNER_USER_ID        from step 6

   Leave GOOGLE_* and LANGFUSE_* blank, and leave CALENDAR_MODE=fake.

   Then scan the file for any value containing a $ and warn me — Next.js expands $VAR
   when loading .env.local, so those values arrive mangled.

9. Run:

   npm run dev

10. Open http://localhost:3000

    - /console — talk to the agent. Try "what are my active commitments?", then
      "I need to record a talk outline by next Friday", then "do I have two 60-minute
      blocks for it?"
    - /dashboard — the read-only weekly view. Password defaults to demo-123. Tell me
      that this default is published in the source and protects nothing, and that
      npm run dashboard:password sets my own.

If something fails, read the exact error and diagnose from that. Do not run Docker or the
Supabase CLI.
- "tenant or user not found" → wrong pooler host or project ref in the connection string.
- "password authentication failed" → the database password in the URL probably contains
  punctuation. Reset it to letters and numbers in the Supabase portal.
- A missing-table error → migrations not applied, or applied out of order.
```

---

## Optional extras, after first boot

Neither is needed to use the app.

**Google Calendar** — swaps the sample calendar for your real one, read-only.
Create an OAuth client (Web application) in Google Cloud Console, add
`http://localhost:3000/api/google-calendar/callback` as an authorised redirect URI, fill the
`GOOGLE_*` block in `.env.local`, set `CALENDAR_MODE=google`, restart, then click **Connect
Google Calendar** on the dashboard. Until it is connected the agent says it cannot see your
calendar rather than inventing availability.

**Langfuse** — traces every turn (model, tokens, cost, each tool call) and lets you edit the
system prompt without a redeploy. Fill the three `LANGFUSE_*` keys and restart. With them
blank the app runs normally, tracing off.
