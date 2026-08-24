import { runTurn } from "@/lib/agent/run";
import { endOpenSession } from "@/lib/agent/session/pg";
import { queryOne } from "@/lib/db/client";
import { sendMessage, sendTyping } from "@/lib/telegram/api";

/**
 * The owner thinks out loud in three messages. Wait a beat after each one and treat the
 * burst as a single turn — cheaper, and much closer to what they meant.
 */
const COALESCE_MS = 1_400;
const TYPING_INTERVAL_MS = 4_000;

type Pending = {
  parts: string[];
  telegramUserId: number;
  displayName?: string;
  timer: ReturnType<typeof setTimeout>;
};

// Module state on a long-lived Node server. Correct for a single replica; a second
// replica would need a database lock instead.
const pending = new Map<string, Pending>();
const chains = new Map<string, Promise<void>>();

/** Serialise work per chat, so two runs can never interleave and corrupt session history. */
function serialise(chatId: string, task: () => Promise<void>): void {
  const previous = chains.get(chatId) ?? Promise.resolve();
  const next = previous.then(task, task).catch((error) => {
    console.error(`[chat ${chatId}] unhandled turn failure:`, error);
  });
  chains.set(chatId, next);
  void next.then(() => {
    if (chains.get(chatId) === next) chains.delete(chatId);
  });
}

/**
 * Telegram re-delivers an update until it receives a 2xx. The primary key is the dedupe:
 * no returned row means we have already accepted this update.
 */
export async function claimUpdate(updateId: number): Promise<boolean> {
  const row = await queryOne<{ update_id: string }>(
    `insert into telegram_updates (update_id) values ($1)
     on conflict (update_id) do nothing
     returning update_id`,
    [updateId],
  );
  return row !== null;
}

export function enqueueMessage(input: {
  chatId: string;
  telegramUserId: number;
  text: string;
  displayName?: string;
}): void {
  const existing = pending.get(input.chatId);
  if (existing) {
    clearTimeout(existing.timer);
    existing.parts.push(input.text);
    existing.timer = setTimeout(() => flush(input.chatId), COALESCE_MS);
    return;
  }

  pending.set(input.chatId, {
    parts: [input.text],
    telegramUserId: input.telegramUserId,
    displayName: input.displayName,
    timer: setTimeout(() => flush(input.chatId), COALESCE_MS),
  });
}

/**
 * Commands are handled before the agent sees anything, so they still work when the
 * conversation itself is broken. /new is the escape hatch: if a session ever ends up in a
 * state the model rejects, starting a fresh one restores the bot without touching data.
 */
const COMMANDS: Record<string, string> = {
  "/new": "requested",
  "/reset": "requested",
  "/start": "requested",
};

async function handleCommand(chatId: string, text: string): Promise<boolean> {
  const command = text.trim().toLowerCase().split(/\s+/)[0];
  const reason = COMMANDS[command];
  if (!reason) return false;

  await endOpenSession(chatId, reason);
  await sendMessage(
    chatId,
    "Fresh start. I've still got all your commitments — only the conversation resets.",
  ).catch(() => {});
  return true;
}

function flush(chatId: string): void {
  const batch = pending.get(chatId);
  if (!batch) return;
  pending.delete(chatId);
  clearTimeout(batch.timer);

  const text = batch.parts.join("\n").trim();
  if (text.length === 0) return;

  serialise(chatId, async () => {
    // Commands bypass the agent entirely, so they work even on a broken session.
    if (await handleCommand(chatId, text)) return;

    const typing = setInterval(() => void sendTyping(chatId), TYPING_INTERVAL_MS);
    void sendTyping(chatId);
    try {
      const { reply } = await runTurn({
        chatId,
        telegramUserId: batch.telegramUserId,
        text,
        displayName: batch.displayName,
        source: "telegram",
      });
      await sendMessage(chatId, reply);
    } catch (error) {
      console.error(`[chat ${chatId}] turn failed:`, error);
      await sendMessage(
        chatId,
        "Something broke on my side and I couldn't finish that. Try again in a moment — " +
          "or send /new to start a fresh conversation. Your commitments are safe either way.",
      ).catch(() => {});
    } finally {
      clearInterval(typing);
    }
  });
}

/** Test/eval helper: wait for a chat's queued work to settle. */
export async function waitForChat(chatId: string): Promise<void> {
  await chains.get(chatId);
}
