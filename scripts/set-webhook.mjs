// Point the Telegram bot at a deployment. Usage:
//   node --env-file=.env.local scripts/set-webhook.mjs https://host
//   node --env-file=.env.local scripts/set-webhook.mjs --info
//   node --env-file=.env.local scripts/set-webhook.mjs --delete

const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

if (!token || !secret) {
  console.error("TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET must be set.");
  process.exit(1);
}

async function call(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const payload = await response.json();
  if (!payload.ok) {
    throw new Error(`${method} failed: ${payload.description}`);
  }
  return payload.result;
}

const arg = process.argv[2];

if (arg === "--info") {
  const info = await call("getWebhookInfo");
  console.log(
    JSON.stringify(
      {
        url: info.url,
        has_custom_certificate: info.has_custom_certificate,
        pending_update_count: info.pending_update_count,
        last_error_date: info.last_error_date
          ? new Date(info.last_error_date * 1000).toISOString()
          : null,
        last_error_message: info.last_error_message ?? null,
        max_connections: info.max_connections,
      },
      null,
      2,
    ),
  );
} else if (arg === "--delete") {
  await call("deleteWebhook", { drop_pending_updates: true });
  console.log("Webhook deleted.");
} else {
  const base = (arg ?? process.env.DEPLOYED_APP_BASE_URL ?? "").replace(/\/$/, "");
  if (!base.startsWith("https://")) {
    console.error("Pass an https base URL, e.g. https://shiori-simplified-production.up.railway.app");
    process.exit(1);
  }
  const url = `${base}/api/telegram`;
  await call("setWebhook", {
    url,
    secret_token: secret,
    allowed_updates: ["message"],
    drop_pending_updates: true,
  });
  const me = await call("getMe");
  console.log(`Webhook set to ${url} for @${me.username}.`);
}
