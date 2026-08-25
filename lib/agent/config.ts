import { OpenAIProvider, setDefaultModelProvider, setOpenAIAPI } from "@openai/agents";
import { env } from "@/lib/env";

let configured = false;

/**
 * Configure the OpenAI-compatible provider once per process.
 * Uses OPENAI_API_BASE (e.g. Mistral, OpenRouter) and OPENAI_API_KEY from env.
 *
 * Non-OpenAI providers only support the Chat Completions API, not the Responses API.
 */
export function ensureProvider(): void {
  if (configured) return;
  configured = true;

  // setOpenAIAPI("chat_completions");

  const provider = new OpenAIProvider({
    apiKey: env.openaiApiKey,
    baseURL: env.openaiApiBase,
  });
  setDefaultModelProvider(provider);
}
