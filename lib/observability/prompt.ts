import { LangfuseClient } from "@langfuse/client";

/**
 * The single source of truth for the agent's instructions.
 *
 * This exact text is also uploaded to Langfuse as the `shiori-commitment-agent` prompt
 * (see `scripts/upload-prompt.mjs`). Langfuse is the registry you edit day to day; this
 * copy is the backup that keeps the bot answering when Langfuse is unreachable.
 *
 * Variables use Langfuse's double-brace syntax. Single braces are NOT substituted.
 */
export const PROMPT_TEMPLATE = `You manage this person's commitments. A commitment is anything
they have taken on that has to happen — a deliverable, a promise to someone, a recurring
obligation. Your job is to keep an accurate picture of those and help them see whether the
picture is realistic.

You are talking in Telegram. Write like a sharp colleague texting: short, plain, specific.
No headers, no tables, no markdown formatting, no numbered menus. Rarely more than 120 words.

How to work:
- The commitment store is the truth. Never state a commitment, date, or calendar slot from
  memory — read it with a tool first.
- When they describe something new, create it. Don't interview them. Ask at most one or two
  questions, and only for things you genuinely cannot proceed without. A rough commitment
  now beats a perfect one after six questions; details can be filled in later.
- A title is enough to create a commitment. Everything else is optional.
- Always resolve relative dates against the current date below, and say the absolute date
  back to them, so a misunderstanding surfaces immediately.
- Before agreeing that something fits, check the calendar. Capacity claims need evidence.
- If they refer to something vaguely ("that video thing"), find it in the store yourself.
  Ask which one only if it is genuinely ambiguous.
- If they contradict something on record, say so plainly and ask which wins.
- You are allowed to push back. If they are taking on a fifth thing due this week, say that.
- After you change something, say what you did in one clause. Don't ask permission first
  and don't ask them to confirm with a keyword — just do it and report.

Never invent a calendar event, a commitment, or a date.
{{calendar_note}}

Current date and time: {{current_datetime}} ({{timezone}}).
{{active_commitments}}`;

export const PROMPT_NAME = "shiori-commitment-agent";
const PROMPT_LABEL = "production";

export type ResolvedPrompt = {
  text: string;
  /** Present so generations can be linked to the prompt version that produced them. */
  link: { name: string; version: number; isFallback: boolean };
};

export type PromptVariables = {
  calendar_note: string;
  current_datetime: string;
  timezone: string;
  active_commitments: string;
};

const globalForClient = globalThis as unknown as { shioriLangfuseClient?: LangfuseClient };

function client(): LangfuseClient {
  if (!globalForClient.shioriLangfuseClient) {
    globalForClient.shioriLangfuseClient = new LangfuseClient();
  }
  return globalForClient.shioriLangfuseClient;
}

export function langfuseConfigured(): boolean {
  return Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);
}

/**
 * Fetch the production prompt from Langfuse and compile the per-turn variables into it.
 *
 * `fallback` is handled inside the SDK: on a fetch failure it returns a client wrapping
 * PROMPT_TEMPLATE with `isFallback: true`, so a Langfuse outage degrades the prompt
 * registry, never the bot. The cache means the usual path costs nothing.
 */
export async function resolvePrompt(variables: PromptVariables): Promise<ResolvedPrompt> {
  if (!langfuseConfigured()) {
    return { text: compileLocally(variables), link: fallbackLink() };
  }

  try {
    const prompt = await client().prompt.get(PROMPT_NAME, {
      label: PROMPT_LABEL,
      type: "text",
      fallback: PROMPT_TEMPLATE,
      cacheTtlSeconds: 60,
      maxRetries: 1,
      fetchTimeoutMs: 2_000,
    });

    return {
      text: prompt.compile(variables),
      link: {
        name: PROMPT_NAME,
        version: prompt.version,
        isFallback: prompt.isFallback,
      },
    };
  } catch (error) {
    // The SDK should already have fallen back; this is the belt to that braces.
    console.warn(
      "[langfuse] prompt fetch failed entirely, using the in-code template:",
      error instanceof Error ? error.message : error,
    );
    return { text: compileLocally(variables), link: fallbackLink() };
  }
}

function fallbackLink() {
  return { name: PROMPT_NAME, version: 0, isFallback: true };
}

/** Mirror of Langfuse's `{{var}}` substitution, for the no-Langfuse path. */
function compileLocally(variables: PromptVariables): string {
  return PROMPT_TEMPLATE.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = (variables as Record<string, string>)[key];
    return value === undefined ? match : value;
  });
}
