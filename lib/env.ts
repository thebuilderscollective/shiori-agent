function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}.`);
  }
  return value;
}

function optional(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.length > 0 ? value : fallback;
}

/**
 * Read lazily rather than at module load: the Next build imports these modules while
 * collecting page data, and a missing variable at that point should not fail the build.
 */
export const env = {
  get databaseUrl() {
    return required("SUPABASE_DATABASE_POOLER_URL");
  },
  get openaiApiKey() {
    return required("OPENAI_API_KEY");
  },
  get model() {
    return optional("OPENAI_MODEL", "gpt-5.4-mini");
  },
  /**
   * This model family defaults to `none`, which silently gives a non-reasoning response.
   * Always send it explicitly.
   */
  get reasoningEffort() {
    return optional("OPENAI_REASONING_EFFORT", "low") as
      | "none"
      | "low"
      | "medium"
      | "high"
      | "xhigh";
  },
  get telegramBotToken() {
    return required("TELEGRAM_BOT_TOKEN");
  },
  get telegramWebhookSecret() {
    return required("TELEGRAM_WEBHOOK_SECRET");
  },
  get telegramOwnerUserId() {
    return Number(required("TELEGRAM_OWNER_USER_ID"));
  },
  get ownerTimeZone() {
    return optional("OWNER_TIME_ZONE", "Asia/Singapore");
  },
  get googleOwnerEmail() {
    return process.env.GOOGLE_OWNER_EMAIL ?? process.env.GOOGLE_CALENDAR_OWNER_EMAIL ?? null;
  },
  /** Idle gap after which the next message starts a new conversation session. */
  get sessionIdleMinutes() {
    return Number(optional("SESSION_IDLE_MINUTES", "120"));
  },
  /** Safety valve: a session this long rolls over rather than growing further. */
  get sessionMaxItems() {
    return Number(optional("SESSION_MAX_ITEMS", "500"));
  },
  /**
   * Rendered-token threshold at which OpenAI compacts the request server-side.
   * Insurance only — a session bounded by the rules above should never reach it.
   */
  get compactThresholdTokens() {
    return Number(optional("COMPACT_THRESHOLD_TOKENS", "100000"));
  },
  get calendarMode() {
    return optional("CALENDAR_MODE", "fake") as "fake" | "google";
  },
  get publicBaseUrl() {
    return optional("PUBLIC_APP_BASE_URL", "http://localhost:3000").replace(/\/$/, "");
  },
} as const;
