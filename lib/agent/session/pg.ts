import type { AgentInputItem, Session } from "@openai/agents";

import { query, queryOne } from "@/lib/db/client";

/**
 * The Agents SDK ships MemorySession and OpenAIConversationsSession; neither survives a
 * redeploy in a form we can inspect. This is the durable one.
 *
 * `item` is stored verbatim. Reasoning items and function-call items carry provider ids
 * that must round-trip exactly, so there is deliberately no normalising into a friendlier
 * message shape.
 */
export class PgSession implements Session {
  private sessionId: string | null = null;

  constructor(
    private readonly ownerId: string,
    private readonly chatId: string,
    /** Cap on replayed history. Keeps cost bounded as a conversation grows. */
    private readonly maxItems = 120,
  ) {}

  async getSessionId(): Promise<string> {
    if (this.sessionId) return this.sessionId;

    const row = await queryOne<{ id: string }>(
      `insert into sessions (owner_id, chat_id) values ($1, $2)
       on conflict (chat_id) do update set chat_id = excluded.chat_id
       returning id`,
      [this.ownerId, this.chatId],
    );
    if (!row) throw new Error("Failed to open session.");
    this.sessionId = row.id;
    return row.id;
  }

  async getItems(limit?: number): Promise<AgentInputItem[]> {
    const sessionId = await this.getSessionId();
    const effective = Math.min(limit ?? this.maxItems, this.maxItems);

    // Take the newest N, then flip back to chronological order.
    const rows = await query<{ item: AgentInputItem }>(
      `select item from (
         select item, id from session_items
         where session_id = $1
         order by id desc
         limit $2
       ) recent
       order by recent.id asc`,
      [sessionId, effective],
    );
    return rows.map((row) => row.item);
  }

  async addItems(items: AgentInputItem[]): Promise<void> {
    if (items.length === 0) return;
    const sessionId = await this.getSessionId();

    // One statement, so ids stay strictly increasing in the order given.
    const values = items.map((_, index) => `($1, $${index + 2}::jsonb)`).join(", ");
    await query(
      `insert into session_items (session_id, item) values ${values}`,
      [sessionId, ...items.map((item) => JSON.stringify(item))],
    );
  }

  async popItem(): Promise<AgentInputItem | undefined> {
    const sessionId = await this.getSessionId();
    const row = await queryOne<{ item: AgentInputItem }>(
      `delete from session_items
       where id = (select id from session_items where session_id = $1 order by id desc limit 1)
       returning item`,
      [sessionId],
    );
    return row?.item;
  }

  async clearSession(): Promise<void> {
    const sessionId = await this.getSessionId();
    await query(`delete from session_items where session_id = $1`, [sessionId]);
  }
}
