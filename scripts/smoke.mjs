// Evidence gate. Usage:
//   BASE_URL=http://localhost:3000 npm run smoke
//   BASE_URL=https://... AGENT_SMOKE=1 npm run smoke
//
// Without AGENT_SMOKE the checks are free and side-effect-free. With it, one real agent
// turn runs, which costs tokens and writes to the commitment store.

const baseUrl = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const checks = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function checkHealth() {
  const response = await fetch(`${baseUrl}/health`, { headers: { Accept: "application/json" } });
  const body = await response.json();
  assert(response.status === 200, `/health returned HTTP ${response.status}`);
  assert(body.status === "ok", `/health returned ${JSON.stringify(body)}`);
  return { check: "health", status: response.status };
}

async function checkLanding() {
  const response = await fetch(baseUrl);
  const html = await response.text();
  assert(response.status === 200, `/ returned HTTP ${response.status}`);
  assert(html.includes("Two ways in"), "/ did not render the landing copy");
  assert(html.includes("/dashboard"), "/ did not link to the dashboard");
  return { check: "landing", status: response.status };
}

// The webhook is the only public write path. An unauthenticated call must never be
// accepted, or anyone who finds the URL can drive the agent and spend the token budget.
async function checkWebhookRejects(label, headers) {
  const response = await fetch(`${baseUrl}/api/telegram`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      update_id: 1,
      message: { chat: { id: 1 }, from: { id: 1 }, text: "hi" },
    }),
  });
  assert(
    response.status === 403,
    `/api/telegram accepted ${label} (HTTP ${response.status})`,
  );
  return { check: label, status: response.status };
}

/**
 * Logs in and then follows the Connect Google Calendar link using the returned cookie —
 * exactly what a browser does. Sending a `Cookie:` header by hand bypasses path scoping and
 * hid a real bug: cookies scoped to `/dashboard` were never sent to
 * `/api/google-calendar/start`, which answered a bare "Not found".
 */
async function checkCookieReachesOAuthStart() {
  const login = await fetch(`${baseUrl}/api/dashboard/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ password: process.env.DASHBOARD_PASSWORD ?? "demo-123" }),
    redirect: "manual",
  });

  const setCookie = login.headers.getSetCookie?.() ?? [];
  const session = setCookie.find((c) => c.startsWith("shiori_dash_session="));
  assert(session, `login did not set a session cookie (HTTP ${login.status})`);

  const path = /;\s*Path=([^;]+)/i.exec(session)?.[1] ?? "";
  assert(
    path === "/",
    `session cookie is scoped to "${path}" — it must be "/" or the OAuth start route 404s`,
  );

  const value = session.split(";")[0];
  const start = await fetch(`${baseUrl}/api/google-calendar/start`, {
    headers: { Cookie: value },
    redirect: "manual",
  });
  assert(
    start.status === 302,
    `/api/google-calendar/start returned ${start.status} for a logged-in session`,
  );
  const target = start.headers.get("location") ?? "";
  assert(
    target.startsWith("https://accounts.google.com/"),
    `OAuth start redirected to ${target.slice(0, 60)} instead of Google`,
  );

  return { check: "oauth-start-reachable", cookiePath: path, status: start.status };
}

async function checkAgentTurn() {
  const started = Date.now();
  const response = await fetch(`${baseUrl}/api/console`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: "what are my active commitments?",
      chatId: `smoke-${Date.now().toString(36)}`,
    }),
  });
  const body = await response.json();
  assert(response.status === 200, `/api/console returned HTTP ${response.status}: ${body.error}`);
  assert(typeof body.reply === "string" && body.reply.length > 0, "the agent returned no reply");
  return {
    check: "agent-turn",
    seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    reply: body.reply.slice(0, 160),
  };
}

try {
  checks.push(await checkHealth());
  checks.push(await checkLanding());
  checks.push(await checkWebhookRejects("webhook-no-secret", {}));
  checks.push(
    await checkWebhookRejects("webhook-wrong-secret", {
      "X-Telegram-Bot-Api-Secret-Token": "definitely-not-the-secret",
    }),
  );
  checks.push(await checkCookieReachesOAuthStart());
  if (process.env.AGENT_SMOKE === "1") {
    checks.push(await checkAgentTurn());
  }

  console.log(
    JSON.stringify(
      { outcome: "passed", checkedAt: new Date().toISOString(), baseUrl, checks },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(
    JSON.stringify(
      {
        outcome: "failed",
        checkedAt: new Date().toISOString(),
        baseUrl,
        completed: checks,
        error: error instanceof Error ? error.message : String(error),
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
}
