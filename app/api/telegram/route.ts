import { claimUpdate, enqueueMessage } from "@/lib/telegram/handle";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type TelegramUpdate = {
  update_id?: number;
  message?: {
    chat?: { id?: number };
    from?: { id?: number; first_name?: string; is_bot?: boolean };
    text?: string;
  };
};

/** Always 200. A non-2xx makes Telegram redeliver, which is never what we want here. */
const ACK = new Response("ok", { status: 200 });

export async function POST(request: Request): Promise<Response> {
  // Gate one: the shared secret Telegram echoes back. Without this the webhook is an
  // open endpoint that anyone who guesses the URL can spend tokens against.
  if (request.headers.get("x-telegram-bot-api-secret-token") !== env.telegramWebhookSecret) {
    return new Response("forbidden", { status: 403 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return ACK;
  }

  const message = update.message;
  const chatId = message?.chat?.id;
  const fromId = message?.from?.id;
  const text = message?.text?.trim();

  if (typeof update.update_id !== "number" || !chatId || !fromId || !text) {
    return ACK;
  }

  // Gate two: single-owner product. Strangers get silence, not an error page.
  if (fromId !== env.telegramOwnerUserId || message?.from?.is_bot) {
    console.warn(`[telegram] ignoring message from unauthorised user ${fromId}`);
    return ACK;
  }

  if (!(await claimUpdate(update.update_id))) {
    console.log(`[telegram] duplicate update ${update.update_id} ignored`);
    return ACK;
  }

  // Ack now, think later: an agent turn takes far longer than Telegram will wait.
  enqueueMessage({
    chatId: String(chatId),
    telegramUserId: fromId,
    text,
    displayName: message?.from?.first_name,
  });

  return ACK;
}
