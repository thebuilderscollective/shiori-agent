# AGENTS.md

## Repository purpose

This repository is a small, disposable deployment spike. It proves that one Next.js
App Router service can serve a responsive browser interaction plus public `/ping` and
`/health` routes locally and on Railway.

Keep changes proportionate to that goal. Do not turn the spike into the broader Shiori
product unless the user explicitly changes the scope.

## Sources of truth

- `spike.md` is the implementation contract and scope boundary.
- `README.md` owns the commands another developer should run.
- `SPIKE-EVIDENCE.md` records historical, actually observed evidence. Never present an
  unrun check or deployment as verified.
- `PRODUCT.md` describes the broader workshop product. It is context, not the contract
  for this spike.

If these documents disagree, call out the mismatch before making a scope-changing
assumption.

## Stack and layout

- Node.js 22 or newer; npm with the committed `package-lock.json`.
- Next.js 16 App Router, React 19, strict TypeScript, and Tailwind CSS 4.
- `app/page.tsx`: the client-side Ping interaction.
- `app/ping/route.ts`: public `GET /ping`.
- `app/health/route.ts`: public `GET /health`.
- `app/globals.css`: global theme and Tailwind import.
- `scripts/smoke.mjs`: API and browser evidence gate.
- `scripts/start.mjs`: production entry point.
- `scripts/prepare-standalone.mjs`: copies runtime assets into standalone output after
  a build.

## Invariants to preserve

- `GET /ping` returns HTTP 200 with JSON `{"message":"pong"}`.
- `GET /health` returns HTTP 200 with JSON `{"status":"ok"}`.
- Both routes stay public and uncached.
- Clicking **Ping** calls the same-origin `/ping` route and visibly reaches **Pong**
  without a page reload.
- The page remains usable at phone and desktop widths and keeps accessible button,
  focus, status, and live-region behavior.
- Production continues to use Next.js standalone output.
- `scripts/start.mjs` must force `HOSTNAME=0.0.0.0`. Railway injects its own `HOSTNAME`;
  allowing the standalone server to bind to it caused a successful deployment to
  return HTTP 502.
- The `postbuild` asset-copy step is part of the production runtime contract.

Do not add authentication, persistence, Supabase, Telegram, Google APIs, queues,
Docker, or dashboard features unless the user explicitly expands the spike.

## Working conventions

- Inspect the relevant contract and nearby code before editing.
- Prefer the smallest coherent change; this implementation is evidence for a question,
  not a production platform.
- Follow the existing formatting: two-space indentation, double quotes, semicolons,
  and trailing commas where the formatter/linter expects them.
- Keep TypeScript strict. Validate unknown external data before using it.
- Add `"use client"` only where browser state, events, or APIs require it; otherwise
  prefer server components and route handlers.
- Use Tailwind utilities for component styling and `app/globals.css` for true globals or
  shared theme tokens.
- Preserve visible loading, success, and failure states for browser interactions.
- Use npm. If dependencies change, update both `package.json` and `package-lock.json`;
  avoid adding a package when the platform or current dependencies already suffice.
- Do not edit generated artifacts such as `.next/`, `next-env.d.ts`, or
  `tsconfig.tsbuildinfo`.
- Do not assume this directory has Git metadata or perform commit/push/PR work unless
  the user asks and a repository is available.

## Verification

Run the narrowest relevant checks, then expand according to risk:

```sh
npm run check
```

Run a production build when changing application code, dependencies, Next.js config,
build scripts, or runtime behavior:

```sh
npm run build
```

For browser behavior, route contracts, responsive UI, or production-start changes, run
the application and smoke gate in separate terminals:

```sh
PORT=3000 npm run start
```

```sh
BASE_URL=http://localhost:3000 npm run smoke
```

The smoke gate checks `/ping`, `/health`, and the Ping interaction at 390×844 and
1440×900. It requires Playwright Chromium; install it once with:

```sh
npx playwright install chromium
```

Only test the public Railway URL or mutate Railway resources when the user explicitly
requests deployment or remote verification. For Railway work, use the repository's
`use-railway` skill and resolve the exact project, environment, and service before
changing anything.

## Documentation and handoff

- Update `README.md` when setup, commands, routes, or deployment behavior changes.
- Update `spike.md` only when the agreed scope or acceptance criteria change.
- Update `SPIKE-EVIDENCE.md` only with fresh observed results, including the target URL,
  timestamp, command outcome, and relevant Railway identifiers for remote runs.
- In the final handoff, state what changed, which checks actually ran, and any remaining
  uncertainty or skipped verification.

## Security and operational boundaries

- The current spike intentionally has no secrets. Never expose future credentials in
  client components, committed files, logs, or evidence documents.
- Treat deployment, domains, environment variables, and service changes as external
  mutations: inspect first and keep them within the user's requested scope.
- Do not remove the `0.0.0.0` binding workaround or standalone asset preparation without
  replacing them with a locally and remotely verified alternative.
