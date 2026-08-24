import type { RunContext } from "@openai/agents";

import type { AgentContext } from "@/lib/agent/context";

/** Tools never throw for expected failures: a returned reason lets the model recover
 *  inside the same turn, where a thrown error would end it. */
export type ToolFailure = { ok: false; reason: string };

export function contextOf(runContext?: RunContext<AgentContext>): AgentContext | null {
  return runContext?.context ?? null;
}

export const MISSING_CONTEXT: ToolFailure = {
  ok: false,
  reason: "internal error: run context unavailable; do not retry, tell the owner something broke",
};

export function parseInstant(value: string | null, label: string): Date | null | ToolFailure {
  if (value === null || value.trim() === "") return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, reason: `${label} is not a valid date; send an ISO 8601 timestamp` };
  }
  return parsed;
}

export function isFailure(value: unknown): value is ToolFailure {
  return typeof value === "object" && value !== null && "ok" in value && value.ok === false;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateId(id: string): ToolFailure | null {
  if (!UUID.test(id.trim())) {
    return {
      ok: false,
      reason: "that is not a commitment id; call list_commitments and use an id from the result",
    };
  }
  return null;
}
