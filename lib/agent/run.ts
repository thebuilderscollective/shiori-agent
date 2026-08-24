import { run, withTrace } from "@openai/agents";

import { agent } from "@/lib/agent/agent";
import { buildCalendar, type AgentContext, type AgentContextBase } from "@/lib/agent/context";
import { buildInstructions } from "@/lib/agent/instructions";
import { PgSession } from "@/lib/agent/session/pg";
import { query, queryOne } from "@/lib/db/client";
import { ensureOwner } from "@/lib/domain/commitments";
import { env } from "@/lib/env";
import type { TraceMetadata } from "@/lib/observability/langfuse-processor";
import { ensureObservability, flushTelemetry } from "@/lib/observability/setup";

export type TurnResult = {
  reply: string;
  runId: string;
  /** True when this turn began a new conversation session. */
  rolledOver: boolean;
};

const MAX_TURNS = 16;
const FALLBACK_REPLY = "I got a bit lost there — say that again?";

/**
 * The single entry point into the agent. The Telegram webhook, the dev console, and any
 * eval harness all come through here — there is no second path.
 */
export async function runTurn(input: {
  chatId: string;
  telegramUserId: number;
  text: string;
  displayName?: string;
  /** Distinguishes telegram / console / eval traffic in Langfuse. */
  source?: string;
  /** /new: retire the open session and start a fresh one for this turn. */
  startNewSession?: boolean;
}): Promise<TurnResult> {
  // Idempotent; must happen in this bundle so the agent's own trace processors are ours.
  await ensureObservability();

  const owner = await ensureOwner(input.telegramUserId, env.ownerTimeZone, input.displayName);
  const timeZone = owner.timezone || env.ownerTimeZone;

  const started = await queryOne<{ id: string }>(
    `insert into runs (chat_id, status, input) values ($1, 'running', $2) returning id`,
    [input.chatId, input.text],
  );
  if (!started) throw new Error("Failed to open run.");
  const runId = started.id;

  const base: AgentContextBase = {
    ownerId: owner.id,
    chatId: input.chatId,
    timeZone,
    now: new Date(),
    calendar: await buildCalendar(owner.id, timeZone),
  };

  // Resolved before the run so the prompt version can be attached to the trace and to
  // every generation inside it.
  const prompt = await buildInstructions(base);
  const context: AgentContext = { ...base, instructions: prompt.text };

  // Resolved up front: the session id keys the Langfuse session, so a rolled-over
  // conversation shows as a separate, navigable session rather than one endless stream.
  const session = new PgSession(owner.id, input.chatId, input.startNewSession);
  const handle = await session.handle();

  const metadata: TraceMetadata = {
    userId: owner.id,
    input: input.text,
    tags: [
      `source:${input.source ?? "unknown"}`,
      `calendar:${base.calendar.kind}`,
      `model:${env.model}`,
      ...(prompt.link.isFallback ? ["prompt:fallback"] : []),
      ...(handle.rolledOver ? [`session:new:${handle.reason}`] : []),
    ],
    promptLink: prompt.link,
    extra: {
      run_id: runId,
      session_seq: handle.seq,
      session_started: handle.rolledOver ? handle.reason : "continued",
      reasoning_effort: env.reasoningEffort,
      prompt_source: prompt.link.isFallback ? "in-code fallback" : "langfuse",
    },
  };

  try {
    const reply = await withTrace(
      "commitment-turn",
      async (trace) => {
        const result = await run(agent(), input.text, {
          context,
          session,
          maxTurns: MAX_TURNS,
        });

        const text =
          typeof result.finalOutput === "string" && result.finalOutput.trim().length > 0
            ? result.finalOutput.trim()
            : FALLBACK_REPLY;

        // Read back by the processor in onTraceEnd, so the trace has a real output.
        if (trace.metadata) trace.metadata.output = text;
        return text;
      },
      // groupId becomes the Langfuse session id, which groups a Telegram conversation
      // into one thread in the Sessions view.
      // One Langfuse session per conversation, not per chat-for-all-time.
      {
        groupId: `${input.chatId}:${handle.seq}`,
        metadata: metadata as Record<string, unknown>,
      },
    );

    await query(
      `update runs set status = 'done', reply = $2, finished_at = now() where id = $1`,
      [runId, reply],
    );
    return { reply, runId, rolledOver: handle.rolledOver };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[run ${runId}] failed:`, message);
    await query(
      `update runs set status = 'failed', error = $2, finished_at = now() where id = $1`,
      [runId, message.slice(0, 2000)],
    );
    throw error;
  } finally {
    // Long-lived server, so the batch would eventually go out anyway — but a turn is a
    // natural boundary and it keeps the UI current while iterating.
    await flushTelemetry();
  }
}
