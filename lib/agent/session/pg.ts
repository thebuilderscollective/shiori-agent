import type { AgentInputItem, Session } from "@openai/agents";

import { query, queryOne, withTransaction } from "@/lib/db/client";
import { env } from "@/lib/env";

/**
 * Durable conversation memory, in sessions that roll over.
 *
 * The SDK ships MemorySession and OpenAIConversationsSession; neither survives a redeploy
 * in a form we can inspect or search. This is the durable one.
 *
 * **History is never truncated.** An earlier version replayed only the newest N items,
 * which one day sliced between a `function_call` and its `function_call_result` and wedged
 * the bot permanently — OpenAI rejects a tool result whose call is absent, and since a
 * failed run persists nothing, every later message reproduced the same failure. Instead of
 * cutting a conversation in the middle, we start a new one:
 *
 *   - idle longer than SESSION_IDLE_MINUTES (default 120), or
 *   - already SESSION_MAX_ITEMS long (default 500), or
 *   - the owner asked, via /new
 *
 * A call and its result therefore always live in the same session, and always both replay.
 *
 * `item` is stored verbatim. Reasoning and function-call items carry provider ids that must
 * round-trip exactly, so there is deliberately no normalising into a friendlier shape.
 */

export type SessionHandle = {
  id: string;
  seq: number;
  /** True when this turn opened a new session rather than continuing one. */
  rolledOver: boolean;
  reason: "continued" | "idle" | "full" | "requested" | "first";
};

type SessionRow = {
  id: string;
  seq: number;
  item_count: number;
  idle_seconds: string;
};

export class PgSession implements Session {
  #handle: SessionHandle | null = null;
  #resolving: Promise<SessionHandle> | null = null;

  constructor(
    private readonly ownerId: string,
    private readonly chatId: string,
    /** Set by /new: retire whatever is open and start fresh. */
    private readonly forceNew = false,
  ) {}

  /** Which session this turn is using, and whether it is a fresh one. */
  async handle(): Promise<SessionHandle> {
    if (this.#handle) return this.#handle;
    if (!this.#resolving) this.#resolving = this.#resolve();
    this.#handle = await this.#resolving;
    return this.#handle;
  }

  async getSessionId(): Promise<string> {
    return (await this.handle()).id;
  }

  async #resolve(): Promise<SessionHandle> {
    const idleSeconds = env.sessionIdleMinutes * 60;
    const maxItems = env.sessionMaxItems;

    return withTransaction(async (client) => {
      // Lock the chat's open session so two concurrent turns cannot both decide to roll.
      const { rows } = await client.query<SessionRow>(
        `select id, seq, item_count,
                extract(epoch from now() - last_activity_at)::text as idle_seconds
         from sessions
         where chat_id = $1 and ended_at is null
         order by created_at desc
         limit 1
         for update`,
        [this.chatId],
      );
      const open = rows[0];

      if (open) {
        const idle = Number(open.idle_seconds);
        const reason: SessionHandle["reason"] | null = this.forceNew
          ? "requested"
          : idle > idleSeconds
            ? "idle"
            : open.item_count >= maxItems
              ? "full"
              : null;

        if (!reason) {
          return { id: open.id, seq: open.seq, rolledOver: false, reason: "continued" };
        }

        await client.query(
          `update sessions set ended_at = now(), ended_reason = $2 where id = $1`,
          [open.id, reason],
        );
        const next = await client.query<{ id: string; seq: number }>(
          `insert into sessions (owner_id, chat_id, seq) values ($1, $2, $3) returning id, seq`,
          [this.ownerId, this.chatId, open.seq + 1],
        );
        console.log(
          `[session] chat ${this.chatId}: rolled over (${reason}) -> seq ${next.rows[0].seq}`,
        );
        return { id: next.rows[0].id, seq: next.rows[0].seq, rolledOver: true, reason };
      }

      // No open session: either the first ever, or the previous one was retired.
      const { rows: last } = await client.query<{ seq: number }>(
        `select coalesce(max(seq), 0) as seq from sessions where chat_id = $1`,
        [this.chatId],
      );
      const seq = Number(last[0]?.seq ?? 0) + 1;
      const created = await client.query<{ id: string }>(
        `insert into sessions (owner_id, chat_id, seq) values ($1, $2, $3) returning id`,
        [this.ownerId, this.chatId, seq],
      );
      return {
        id: created.rows[0].id,
        seq,
        rolledOver: seq > 1,
        reason: seq > 1 ? "idle" : "first",
      };
    });
  }

  /**
   * The whole session, in order. No cap — the session is already bounded by the rollover
   * rules, so there is nothing to truncate and no pair to accidentally split.
   */
  async getItems(limit?: number): Promise<AgentInputItem[]> {
    const sessionId = await this.getSessionId();

    if (typeof limit === "number" && limit >= 0) {
      // The SDK may ask for the most recent N. Honour it, but only ever for a read the
      // caller explicitly scoped; we never impose one of our own.
      const rows = await query<{ item: AgentInputItem }>(
        `select item from (
           select item, id from session_items where session_id = $1 order by id desc limit $2
         ) recent order by recent.id asc`,
        [sessionId, limit],
      );
      return rows.map((row) => row.item);
    }

    const rows = await query<{ item: AgentInputItem }>(
      `select item from session_items where session_id = $1 order by id`,
      [sessionId],
    );
    return rows.map((row) => row.item);
  }

  async addItems(items: AgentInputItem[]): Promise<void> {
    if (items.length === 0) return;
    const sessionId = await this.getSessionId();

    await withTransaction(async (client) => {
      // One statement, so ids stay strictly increasing in the order given.
      const values = items.map((_, index) => `($1, $${index + 2}::jsonb)`).join(", ");
      await client.query(
        `insert into session_items (session_id, item) values ${values}`,
        [sessionId, ...items.map((item) => JSON.stringify(item))],
      );
      await client.query(
        `update sessions
         set item_count = item_count + $2, last_activity_at = now()
         where id = $1`,
        [sessionId, items.length],
      );
    });
  }

  async popItem(): Promise<AgentInputItem | undefined> {
    const sessionId = await this.getSessionId();
    const row = await queryOne<{ item: AgentInputItem }>(
      `delete from session_items
       where id = (select id from session_items where session_id = $1 order by id desc limit 1)
       returning item`,
      [sessionId],
    );
    if (row) {
      await query(
        `update sessions set item_count = greatest(item_count - 1, 0) where id = $1`,
        [sessionId],
      );
    }
    return row?.item;
  }

  /**
   * Retires the current session rather than deleting rows. The transcript stays on disk for
   * the dashboard and for any future recall over past conversations.
   */
  async clearSession(): Promise<void> {
    const sessionId = await this.getSessionId();
    await query(
      `update sessions set ended_at = now(), ended_reason = 'cleared' where id = $1`,
      [sessionId],
    );
    this.#handle = null;
    this.#resolving = null;
  }
}

/** Ends whatever session is open for a chat. The next message starts a fresh one. */
export async function endOpenSession(chatId: string, reason: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    `update sessions set ended_at = now(), ended_reason = $2
     where chat_id = $1 and ended_at is null
     returning id`,
    [chatId, reason],
  );
  return row !== null;
}
