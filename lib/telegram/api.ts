import { env } from "@/lib/env";

const TELEGRAM_MAX_CHARS = 4096;

async function call<T>(method: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${env.telegramBotToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as { ok: boolean; result?: T; description?: string };
  if (!payload.ok) {
    throw new Error(`Telegram ${method} failed: ${payload.description ?? response.status}`);
  }
  return payload.result as T;
}

/**
 * Plain text on purpose. A model that writes **bold** would make MarkdownV2 reject the
 * whole message, so the reply is never a formatting gamble.
 */
export async function sendMessage(chatId: string, text: string): Promise<void> {
  for (const part of chunk(text)) {
    await call("sendMessage", {
      chat_id: chatId,
      text: part,
      link_preview_options: { is_disabled: true },
    });
  }
}

export async function sendTyping(chatId: string): Promise<void> {
  try {
    await call("sendChatAction", { chat_id: chatId, action: "typing" });
  } catch {
    // A missing typing indicator is never worth failing a turn over.
  }
}

export async function setWebhook(url: string): Promise<void> {
  await call("setWebhook", {
    url,
    secret_token: env.telegramWebhookSecret,
    allowed_updates: ["message"],
    drop_pending_updates: true,
  });
}

/** Split on paragraph, then line, then hard characters — never mid-word if avoidable. */
export function chunk(text: string, limit = TELEGRAM_MAX_CHARS): string[] {
  if (text.length <= limit) return [text];

  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > limit) {
    const window = remaining.slice(0, limit);
    const breakAt = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf("\n"), window.lastIndexOf(" "));
    const cut = breakAt > limit * 0.6 ? breakAt : limit;
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}
