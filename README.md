# Shiori Ping Spike

A small Next.js application that proves a browser UI and public API routes can run
locally and on Railway from the same source.

## What it does

- `/` shows a responsive page with a **Ping** button.
- `GET /ping` returns `{"message":"pong"}`.
- `GET /health` returns `{"status":"ok"}`.

The page and both API routes are intentionally public for this throwaway spike.

## Requirements

- Node.js 22 or newer
- npm

## Run locally

```sh
npm install
npm run dev
```

Visit `http://localhost:3000`.

To exercise the production build locally:

```sh
npm run build
PORT=3000 npm run start
```

## Verify

Install Chromium for the browser smoke check once:

```sh
npx playwright install chromium
```

With the application running:

```sh
BASE_URL=http://localhost:3000 npm run smoke
```

The command checks `/ping`, `/health`, and the Ping button at phone and desktop
viewport sizes. It exits non-zero if any assertion fails.

## Deploy to Railway

Deploy this local directory directly; no GitHub repository is required:

```sh
railway up --detach -m "Deploy Shiori browser ping spike"
```

If Railway needs authentication or a new project, `railway up` guides that flow. After
the build reaches `SUCCESS`, generate or inspect the public domain with the Railway CLI
or MCP server.

The standalone production wrapper intentionally binds to `0.0.0.0`. Railway injects a
container-specific `HOSTNAME`; allowing Next.js to bind to that value can make an
otherwise successful deployment return HTTP 502 through the public edge.

Run the same evidence gate against that domain:

```sh
BASE_URL=https://<generated-domain> npm run smoke
```

Record the terminal deployment identifiers and smoke result in `SPIKE-EVIDENCE.md`.
