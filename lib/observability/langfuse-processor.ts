import type { Span, SpanData, Trace, TracingProcessor } from "@openai/agents";
import {
  LangfuseOtelSpanAttributes,
  startObservation,
  type LangfuseObservation,
  type LangfuseObservationType,
} from "@langfuse/tracing";

/**
 * Bridges the OpenAI Agents SDK's own tracing into Langfuse.
 *
 * Langfuse has no official integration for `@openai/agents` (the JS SDK) — the maintainers
 * point at exactly this approach: implement `TracingProcessor` and translate. The Agents
 * SDK hands us a tree with ids, parent ids and timestamps already, so observations are
 * created with an explicit parent rather than relying on async context, which the
 * processor callbacks do not reliably share with the code that started the run.
 *
 * Observations are opened in `onSpanStart` (parents always start before children) and
 * finalised in `onSpanEnd`, so timings are the SDK's own, not ours.
 */

/** Put on the Agents SDK trace via `withTrace(..., { metadata })`. */
export type TraceMetadata = {
  userId?: string;
  input?: unknown;
  /** Set inside the traced function so `onTraceEnd` can record the final reply. */
  output?: unknown;
  tags?: string[];
  promptLink?: { name: string; version: number; isFallback: boolean };
  extra?: Record<string, unknown>;
};

type AnySpan = Span<SpanData>;

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function usageOf(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const source = raw as Record<string, unknown>;
  const usage: Record<string, number> = {};
  for (const [from, to] of [
    ["input_tokens", "input"],
    ["output_tokens", "output"],
    ["total_tokens", "total"],
    ["cached_input_tokens", "cache_read_input_tokens"],
    ["cache_write_input_tokens", "cache_creation_input_tokens"],
  ] as const) {
    const value = source[from];
    if (typeof value === "number") usage[to] = value;
  }
  return Object.keys(usage).length > 0 ? usage : undefined;
}

type Mapped = {
  name: string;
  asType: LangfuseObservationType;
  attributes: Record<string, unknown>;
  /** Emit nothing for this span; its children attach to its parent instead. */
  skip?: boolean;
};

/**
 * Give every span its most specific Langfuse observation type. A flat wall of generic
 * spans is what makes a trace unreadable, and the Agent Graph is built from these types.
 */
function mapSpan(span: AnySpan, meta: TraceMetadata): Mapped {
  const data = span.spanData as Record<string, unknown> & { type: string };

  switch (data.type) {
    case "agent":
      return {
        name: String(data.name ?? "agent"),
        asType: "agent",
        attributes: {
          metadata: {
            tools: data.tools,
            handoffs: data.handoffs,
            output_type: data.output_type,
          },
        },
      };

    case "function":
      return {
        name: String(data.name ?? "tool"),
        asType: "tool",
        attributes: {
          input: parseMaybeJson(data.input),
          output: parseMaybeJson(data.output),
          ...(data.mcp_data ? { metadata: { mcp_data: data.mcp_data } } : {}),
        },
      };

    case "generation":
      return {
        name: "generation",
        asType: "generation",
        attributes: {
          model: data.model,
          input: data.input,
          output: data.output,
          modelParameters: data.model_config as Record<string, string | number> | undefined,
          usageDetails: usageOf(data.usage),
          prompt: meta.promptLink,
        },
      };

    // What the Responses API path actually emits, and where the real model call lives.
    case "response": {
      const response = data._response as Record<string, unknown> | undefined;
      return {
        name: "responses.create",
        asType: "generation",
        attributes: {
          model: response?.model,
          input: data._input,
          output: response?.output ?? response,
          usageDetails: usageOf(response?.usage),
          prompt: meta.promptLink,
          metadata: { response_id: data.response_id },
        },
      };
    }

    case "handoff":
      return {
        name: `handoff: ${String(data.from_agent ?? "?")} → ${String(data.to_agent ?? "?")}`,
        asType: "span",
        attributes: { metadata: { from: data.from_agent, to: data.to_agent } },
      };

    case "guardrail":
      return {
        name: String(data.name ?? "guardrail"),
        asType: "guardrail",
        attributes: { output: { triggered: data.triggered } },
      };

    case "custom":
      return {
        name: String(data.name ?? "custom"),
        asType: "span",
        attributes: { metadata: data.data },
      };

    case "turn":
      return {
        name: `turn ${String(data.turn ?? "")}`.trim(),
        asType: "chain",
        attributes: {
          usageDetails: usageOf(data.usage),
          metadata: { agent: data.agent_name },
        },
      };

    // The SDK's top-level task span carries the workflow name, which is the same name we
    // already gave the trace root. Emitting it would double-represent one unit of work,
    // so it is dropped and its children are re-parented onto the root.
    case "task":
      return {
        name: String(data.name ?? "task"),
        asType: "chain",
        attributes: {},
        skip: true,
      };

    default:
      return {
        name: String(data.name ?? data.type),
        asType: "span",
        attributes: { metadata: data },
      };
  }
}

export class LangfuseAgentsTracingProcessor implements TracingProcessor {
  #roots = new Map<string, LangfuseObservation>();
  #spans = new Map<string, LangfuseObservation>();
  #meta = new Map<string, TraceMetadata>();
  /** Skipped span id -> the observation its children should attach to instead. */
  #aliases = new Map<string, LangfuseObservation>();

  async onTraceStart(trace: Trace): Promise<void> {
    const meta = (trace.metadata ?? {}) as TraceMetadata;
    this.#meta.set(trace.traceId, meta);

    const root = startObservation(
      trace.name,
      {
        input: meta.input,
        metadata: {
          ...meta.extra,
          agents_sdk_trace_id: trace.traceId,
          prompt_version: meta.promptLink?.version,
          prompt_is_fallback: meta.promptLink?.isFallback,
        },
        environment: process.env.NODE_ENV,
      },
      { asType: "agent" },
    );

    // Trace-level fields: what makes Sessions and per-user filtering work in the UI.
    const otel = root.otelSpan;
    otel.setAttribute(LangfuseOtelSpanAttributes.TRACE_NAME, trace.name);
    if (trace.groupId) {
      otel.setAttribute(LangfuseOtelSpanAttributes.TRACE_SESSION_ID, trace.groupId);
    }
    if (meta.userId) {
      otel.setAttribute(LangfuseOtelSpanAttributes.TRACE_USER_ID, meta.userId);
    }
    if (meta.tags?.length) {
      otel.setAttribute(LangfuseOtelSpanAttributes.TRACE_TAGS, meta.tags);
    }
    root.setTraceIO({ input: meta.input });

    this.#roots.set(trace.traceId, root);
  }

  async onTraceEnd(trace: Trace): Promise<void> {
    const root = this.#roots.get(trace.traceId);
    // Re-read: the traced function mutates metadata.output once it has the reply.
    const meta = (trace.metadata ?? {}) as TraceMetadata;

    if (root) {
      root.updateOtelSpanAttributes({ output: meta.output });
      root.setTraceIO({ input: meta.input, output: meta.output });
      root.end();
    }

    this.#roots.delete(trace.traceId);
    this.#meta.delete(trace.traceId);
    this.#aliases.clear();
    for (const [spanId, observation] of this.#spans) {
      // Anything still open when the trace closes would otherwise leak.
      observation.end();
      this.#spans.delete(spanId);
    }
  }

  async onSpanStart(span: AnySpan): Promise<void> {
    const meta = this.#meta.get(span.traceId) ?? {};
    const parent = span.parentId
      ? (this.#spans.get(span.parentId) ?? this.#aliases.get(span.parentId))
      : this.#roots.get(span.traceId);
    if (!parent) return;

    const mapped = mapSpan(span, meta);
    if (mapped.skip) {
      this.#aliases.set(span.spanId, parent);
      return;
    }

    const observation = parent.startObservation(mapped.name, mapped.attributes, {
      asType: mapped.asType,
      ...(span.startedAt ? { startTime: new Date(span.startedAt) } : {}),
    } as never);

    this.#spans.set(span.spanId, observation);
  }

  async onSpanEnd(span: AnySpan): Promise<void> {
    const observation = this.#spans.get(span.spanId);
    if (!observation) {
      this.#aliases.delete(span.spanId);
      return;
    }

    const meta = this.#meta.get(span.traceId) ?? {};
    const mapped = mapSpan(span, meta);

    observation.updateOtelSpanAttributes({
      ...mapped.attributes,
      ...(span.error
        ? {
            level: "ERROR" as const,
            statusMessage: span.error.message,
            metadata: { ...(mapped.attributes.metadata ?? {}), error: span.error.data },
          }
        : {}),
    });
    observation.end(span.endedAt ? new Date(span.endedAt) : undefined);
    this.#spans.delete(span.spanId);
  }

  async shutdown(): Promise<void> {
    await this.forceFlush();
  }

  async forceFlush(): Promise<void> {
    // Flushing the OTel pipeline is the span processor's job; see instrumentation.ts.
  }
}
