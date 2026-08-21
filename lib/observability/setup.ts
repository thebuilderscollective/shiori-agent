import type { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

/**
 * Observability wiring, built to survive Next.js bundling.
 *
 * Two things bit us here, both worth keeping in mind before "simplifying" this file:
 *
 * 1. Next bundles `instrumentation.ts` separately from route handlers, so module-level
 *    state is not shared between them. The Agents SDK keeps its trace processors in plain
 *    module state, so `setTraceProcessors` has to be called from the bundle that actually
 *    runs the agent — otherwise the default OpenAI exporter stays installed there and
 *    logs `[non-fatal] Tracing client error 400` while nothing reaches Langfuse.
 *
 * 2. Relying on OpenTelemetry's *global* provider silently produced no spans at all:
 *    `startObservation` returned non-recording spans, with no error to notice. So the
 *    provider is created once, stashed on `globalThis`, and bound explicitly in every
 *    bundle via `setLangfuseTracerProvider`.
 *
 * Hence the split below: `ensureProvider` runs once per process; `bind` runs once per
 * bundle. Both are idempotent and cheap.
 */

type ObservabilityState = {
  provider?: NodeTracerProvider;
  flush?: () => Promise<void>;
  creating?: Promise<void>;
  disabled?: boolean;
};

const globalForObservability = globalThis as unknown as {
  shioriObservability?: ObservabilityState;
};

function state(): ObservabilityState {
  if (!globalForObservability.shioriObservability) {
    globalForObservability.shioriObservability = {};
  }
  return globalForObservability.shioriObservability;
}

/** Per-bundle, not per-process: deliberately module-level rather than on globalThis. */
let boundInThisBundle = false;

async function ensureProvider(): Promise<void> {
  const current = state();
  if (current.provider || current.disabled) return;

  if (!current.creating) {
    current.creating = (async () => {
      const { NodeTracerProvider } = await import("@opentelemetry/sdk-trace-node");
      const { LangfuseSpanProcessor } = await import("@langfuse/otel");

      const spanProcessor = new LangfuseSpanProcessor({
        publicKey: process.env.LANGFUSE_PUBLIC_KEY,
        secretKey: process.env.LANGFUSE_SECRET_KEY,
        baseUrl: process.env.LANGFUSE_BASE_URL,
        environment: process.env.NODE_ENV ?? "development",
      });

      const provider = new NodeTracerProvider({ spanProcessors: [spanProcessor] });
      current.provider = provider;
      current.flush = () => spanProcessor.forceFlush();

      console.log(
        `[langfuse] tracing enabled -> ${process.env.LANGFUSE_BASE_URL ?? "https://cloud.langfuse.com"}`,
      );
    })();
  }

  await current.creating;
}

/**
 * Idempotent. Safe and cheap to await on every turn — and it must be awaited from the
 * bundle that runs the agent, not only from `instrumentation.ts`.
 */
export async function ensureObservability(): Promise<void> {
  if (boundInThisBundle) return;

  try {
    const current = state();

    if (!process.env.LANGFUSE_PUBLIC_KEY || !process.env.LANGFUSE_SECRET_KEY) {
      current.disabled = true;
      boundInThisBundle = true;
      // Stop the default exporter 400ing against OpenAI on every single run.
      const { setTracingDisabled } = await import("@openai/agents");
      setTracingDisabled(true);
      console.warn("[langfuse] keys missing — tracing disabled, the agent still runs.");
      return;
    }

    await ensureProvider();

    const [{ setLangfuseTracerProvider }, { setTraceProcessors }, { LangfuseAgentsTracingProcessor }] =
      await Promise.all([
        import("@langfuse/tracing"),
        import("@openai/agents"),
        import("@/lib/observability/langfuse-processor"),
      ]);

    if (current.provider) setLangfuseTracerProvider(current.provider);
    setTraceProcessors([new LangfuseAgentsTracingProcessor()]);

    boundInThisBundle = true;
  } catch (error) {
    // Observability must never be the reason the bot stops answering.
    boundInThisBundle = true;
    console.error(
      "[langfuse] setup failed, continuing without tracing:",
      error instanceof Error ? error.message : error,
    );
  }
}

export async function flushTelemetry(): Promise<void> {
  const { flush } = state();
  if (!flush) return;
  try {
    await flush();
  } catch (error) {
    console.warn("[langfuse] flush failed:", error instanceof Error ? error.message : error);
  }
}
