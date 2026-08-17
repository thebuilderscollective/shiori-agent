# Spike: Browser Ping-Pong on Railway

*A small, time-boxed, throwaway investigation. The code is disposable; the answer is the
deliverable. Source: builder scope and `PRODUCT.md` as of 2026-07-26.*

**Time box:** 3 hours

## Goal — the question this spike answers

Can a small Next.js application serve a browser interaction and two public API routes,
run natively on a local machine, and be deployed without GitHub to a publicly reachable
Railway URL using the Railway CLI and MCP server?

## Why it de-risks

This proves the thinnest end-to-end web path needed by the later Shiori dashboard:
responsive browser UI, same-origin API calls, a Node.js runtime, local execution, and a
repeatable Railway deployment. It also tests a stack that can later receive Telegram
webhooks and call Google APIs from server-side modules without putting either integration
inside this spike.

The spike retires uncertainty about:

- whether Next.js UI and route handlers work together in one Railway service;
- whether Railway exposes the page, `/ping`, and `/health` to the public internet;
- whether the same source runs locally with native Node.js; and
- whether CLI deployment plus MCP-based inspection works without a Git repository.

## Scope

**In — builder's original scope:**

- a small ping pong application
- a /health api which ispublicly accessible
- I want this applicaiton to be deployed on railwaay and accessible to be from anywhere -- both the API /ping and /health API
- I also want to be able to deploy this application locally later if needed.

**In — clarified behaviour:**

- A minimal browser page at `/` with a **Ping** button.
- Clicking **Ping** calls `GET /ping` and displays **Pong** without a page reload.
- `GET /ping` returns HTTP 200 and JSON `{"message":"pong"}`.
- `GET /health` returns HTTP 200 and JSON `{"status":"ok"}`.
- The page and both API routes are public and require no authentication.
- The page works at phone and desktop widths.
- A smoke check exercises the deployed browser interaction and both deployed API routes.
- A README records the exact local-run, Railway-deploy, and verification commands.

**Out:**

- An actual playable table-tennis game.
- Telegram or Google API integration.
- Supabase, persistence, authentication, user accounts, or secrets.
- The Shiori weekly dashboard described in `PRODUCT.md`.
- Scheduled work, queues, background workers, or proactive reminders.
- Docker and Docker Compose.
- GitHub-based deployment or automatic deployment from a branch.
- Production hardening beyond the public smoke evidence: rate limiting, scaling,
  monitoring, alerting, custom domains, and uptime guarantees.

## Decisions (from grilling)

- **Behaviour:** `/` has one Ping button; it calls `GET /ping` and renders Pong.
  `/ping` and `/health` return the exact HTTP 200 JSON bodies defined above.
- **Stack:** Next.js App Router, TypeScript, and Tailwind CSS on Node.js.
- **Local setup:** Native Node.js using npm and `npm run dev`; Docker is not required.
- **Evidence loop runs:** Primarily against the deployed Railway URL. The same smoke
  command accepts a local base URL for diagnosis.
- **Deploy target:** One Railway web service, deployed from the local directory using the
  Railway CLI. Use the Railway MCP server to create or select the target project when
  appropriate and to inspect service status, deployments, logs, and public networking.
- **Access:** Public, with no authentication, for `/`, `/ping`, and `/health`.
- **Deployment source:** Local working directory; no GitHub repository dependency.
- *Assumed:* npm is the package manager, Node.js LTS is available, the API is same-origin
  with the page, Railway supplies `PORT`, and the spike contains no secrets.

## Plan

1. Scaffold the smallest Next.js App Router project with TypeScript and Tailwind CSS.
2. Implement `GET /ping` and `GET /health` as uncached route handlers with the exact
   response contracts above.
3. Build the one-button browser page and make its success and failure states visible.
4. Add automated smoke coverage that can target any `BASE_URL`:
   - load `/`, click **Ping**, and observe **Pong**;
   - request `/ping` and assert status, content type, and JSON body; and
   - request `/health` and assert status, content type, and JSON body.
5. Confirm native local development and a local production build.
6. Configure the application to listen on Railway's supplied `PORT` and build it using
   Railway's supported Next.js deployment path.
7. Use the Railway MCP server to resolve the project/service, then use the Railway CLI to
   deploy the local directory and generate a public domain.
8. Run the evidence loop against the generated public URL and record the commands,
   timestamp, deployed URL, and pass/fail output in `SPIKE-EVIDENCE.md`.
9. Record the answer and any follow-on constraints in the spike evidence, then treat the
   implementation as disposable.

## Done when (observable)

- Visiting the public Railway root URL shows the Ping page at phone and desktop widths.
- Clicking **Ping** on the public page displays **Pong** without reloading.
- `GET <public-url>/ping` returns HTTP 200, JSON content type, and
  `{"message":"pong"}`.
- `GET <public-url>/health` returns HTTP 200, JSON content type, and
  `{"status":"ok"}`.
- The deployed evidence command passes from outside Railway, not only from the service
  container.
- `npm install` followed by `npm run dev` starts the same application locally.
- `npm run build` succeeds and the production server honors the `PORT` environment
  variable.
- `README.md` lets another builder run locally, deploy with the Railway CLI/MCP workflow,
  and repeat the smoke check without relying on GitHub.
- `SPIKE-EVIDENCE.md` states whether the goal was proved, includes the public URL and
  observed results, and records any deployment-specific constraints discovered.

## Run locally

Development:

```sh
npm install
npm run dev
```

Then visit `http://localhost:3000`.

Local evidence in a second terminal:

```sh
BASE_URL=http://localhost:3000 npm run smoke
```

Production-mode check:

```sh
npm run build
PORT=3000 npm run start
```

## Deploy

Use the Railway MCP server first to identify or create the intended project and service,
confirm the environment, and avoid deploying to the wrong target. Then deploy the local
working directory with the CLI:

```sh
railway login
railway init
railway up
railway domain
railway status
```

If the MCP server reports that the project already exists, use `railway link` instead of
`railway init`. Capture the generated Railway public URL, then run:

```sh
BASE_URL=https://<generated-domain> npm run smoke
```

Finally, use the Railway MCP server to confirm that the deployment is active, inspect the
service logs, and verify that public networking points at the deployed web service.

## Evidence loop

`npm run smoke` is the evidence gate. It must accept `BASE_URL` and fail with a non-zero
exit code if any browser or API assertion fails.

The required gate runs against the generated Railway public URL. Running it against
`http://localhost:3000` is useful for diagnosis but does not complete the spike. Record
the deployed run in `SPIKE-EVIDENCE.md` with:

- timestamp and public base URL;
- Railway project, environment, service, and deployment identifiers;
- browser Ping result;
- `/ping` status and response body;
- `/health` status and response body;
- smoke command exit status; and
- the final answer: proved, disproved, or still uncertain.

## Open questions

- Does Railway's current Next.js build path need any project-specific standalone-output
  or start-command adjustment for this application?
- Do Railway CLI and MCP operations expose enough deployment identifiers and logs to make
  the evidence reproducible without GitHub?
- What is the smallest clean boundary for moving future Telegram polling, schedules, or
  long-running work into a separate Railway worker service?
- Which Google API and authentication model will the eventual product need? That decision
  remains outside this deployment spike.
