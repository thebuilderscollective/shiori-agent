# Spike evidence: Browser Ping-Pong on Railway

Status: **Proved**

## Local verification

Verified on 2026-07-26 with Next.js 16.2.12:

- `npm run check` — passed TypeScript and ESLint checks.
- `npm run build` — passed and produced standalone output.
- `PORT=3000 npm run start` — listened on `0.0.0.0:3000`.
- `BASE_URL=http://localhost:3000 npm run smoke` — passed at
  `2026-07-26T14:58:40.811Z`.
- `/ping` returned HTTP 200, JSON content type, and `{"message":"pong"}`.
- `/health` returned HTTP 200, JSON content type, and `{"status":"ok"}`.
- The browser Ping interaction displayed **Pong** at 390×844 and 1440×900.

## Railway deployment

- Project: `shiori-spike`
- Project ID: `d8806797-6bb9-495b-8e10-b13122a6eff6`
- Environment: `production`
- Environment ID: `0a533591-3fce-4904-8fb3-84d0f52346e7`
- Service: `shiori-spike`
- Service ID: `15ab9853-c3ea-4387-8486-254e60204693`
- Successful deployment ID: `9b84a803-d165-4680-8f02-ea7a5896cbe2`
- Public URL: <https://shiori-spike-production.up.railway.app>
- Domain status: `ACTIVE`, targeting port 8080.
- Runtime evidence: Next.js reported `Network: http://0.0.0.0:8080`.

### Constraint discovered

The first new deployment, `5470e275-f380-47ae-96eb-e7e817b48a82`, reached Railway
`SUCCESS` but public requests returned HTTP 502. Railway injected `HOSTNAME` as the
container hostname, and the standalone Next.js server bound to that interface instead of
the Railway edge interface.

The production start wrapper now forces `HOSTNAME=0.0.0.0`. Deployment
`9b84a803-d165-4680-8f02-ea7a5896cbe2` then started on `0.0.0.0:8080`, and public
requests succeeded.

## Public smoke verification

`BASE_URL=https://shiori-spike-production.up.railway.app npm run smoke` passed at
`2026-07-26T14:59:49.729Z`.

- `GET /ping` — HTTP 200, `application/json`, `{"message":"pong"}`.
- `GET /health` — HTTP 200, `application/json`, `{"status":"ok"}`.
- `/` loaded with its production JavaScript and CSS assets.
- Clicking **Ping** displayed **Pong** at 390×844.
- Clicking **Ping** displayed **Pong** at 1440×900.
- Railway HTTP logs independently recorded HTTP 200 for `/`, `/ping`, `/health`, and the
  browser assets.

## Answer

**Proved:** one Next.js App Router service can host the responsive browser UI, `/ping`,
and `/health`; run natively with Node.js; and deploy from a local directory to a public
Railway service through the CLI while being inspected through MCP.

For standalone Next.js on this Railway runtime, explicitly bind the server to
`0.0.0.0` rather than accepting Railway's injected `HOSTNAME`. Telegram webhooks and
Google API calls can later use server-side route handlers/modules; continuous polling,
scheduling, and other long-running work should remain candidates for a separate Railway
worker.
