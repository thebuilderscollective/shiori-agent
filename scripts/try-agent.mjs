// Drive a multi-turn conversation against a running instance, through the same
// runTurn() the Telegram webhook uses.
//
//   npm run dev
//   node scripts/try-agent.mjs "what are my commitments?" "and next week?"
//   BASE_URL=https://... TRY_CHAT_ID=demo node scripts/try-agent.mjs "hello"

const baseUrl = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const chatId = process.env.TRY_CHAT_ID ?? `try-${Date.now().toString(36)}`;
const messages = process.argv.slice(2);

if (messages.length === 0) {
  console.error('Pass at least one message: node scripts/try-agent.mjs "hello"');
  process.exit(1);
}

console.log(`thread: ${chatId}  ·  ${baseUrl}`);

for (const text of messages) {
  console.log(`\n\x1b[36myou    ›\x1b[0m ${text}`);
  const started = Date.now();

  const response = await fetch(`${baseUrl}/api/console`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, chatId }),
  });
  const payload = await response.json();
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  if (!response.ok) {
    console.log(`\x1b[31merror  ›\x1b[0m ${payload.error ?? response.status}  (${seconds}s)`);
    process.exit(1);
  }
  console.log(`\x1b[32mshiori ›\x1b[0m ${payload.reply}`);
  console.log(`\x1b[2m         ${seconds}s · run ${payload.runId}\x1b[0m`);
}
