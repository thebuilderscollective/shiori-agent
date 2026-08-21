import { tool, type RunContext } from "@openai/agents";
import { z } from "zod";

import type { AgentContext } from "@/lib/agent/context";
import {
  MISSING_CONTEXT,
  contextOf,
  isFailure,
  parseInstant,
  validateId,
} from "@/lib/agent/tools/shared";
import {
  addNote,
  createCommitment,
  getCommitment,
  listCommitments,
  updateCommitment,
  type Commitment,
} from "@/lib/domain/commitments";
import { formatDateForOwner } from "@/lib/time";

const STATUS = z.enum(["active", "paused", "done", "dropped"]);

/** Compact projection. Every extra field is tokens on every later turn. */
function summarise(commitment: Commitment, timeZone: string) {
  return {
    id: commitment.id,
    title: commitment.title,
    status: commitment.status,
    due: commitment.due_at ? formatDateForOwner(commitment.due_at, timeZone) : null,
    due_iso: commitment.due_at ? commitment.due_at.toISOString() : null,
    estimated_minutes: commitment.estimated_minutes,
    next_step: commitment.next_step,
  };
}

export const listCommitmentsTool = tool({
  name: "list_commitments",
  description:
    "List the owner's commitments. Use this before answering anything about what they have " +
    "on, and to resolve a vague reference like 'the video thing' to a real id.",
  parameters: z.object({
    status: STATUS.nullable().describe("Filter by status. Null means every status."),
    due_before: z
      .string()
      .nullable()
      .describe("ISO 8601 timestamp. Only commitments with a due date at or before this."),
    query: z
      .string()
      .nullable()
      .describe("Case-insensitive substring match against title and reason."),
  }),
  async execute(args, runContext?: RunContext<AgentContext>) {
    const context = contextOf(runContext);
    if (!context) return MISSING_CONTEXT;

    const dueBefore = parseInstant(args.due_before, "due_before");
    if (isFailure(dueBefore)) return dueBefore;

    const rows = await listCommitments(context.ownerId, {
      status: args.status,
      dueBefore,
      search: args.query,
    });
    return {
      ok: true,
      count: rows.length,
      commitments: rows.map((row) => summarise(row, context.timeZone)),
    };
  },
});

export const getCommitmentTool = tool({
  name: "get_commitment",
  description:
    "Full detail for one commitment, including its five most recent history events. Use " +
    "this when the owner asks how something is going or what changed.",
  parameters: z.object({
    id: z.string().describe("Commitment id from list_commitments."),
  }),
  async execute(args, runContext?: RunContext<AgentContext>) {
    const context = contextOf(runContext);
    if (!context) return MISSING_CONTEXT;

    const invalid = validateId(args.id);
    if (invalid) return invalid;

    const found = await getCommitment(context.ownerId, args.id.trim());
    if (!found) {
      return { ok: false, reason: "no commitment with that id; call list_commitments first" };
    }

    return {
      ok: true,
      commitment: {
        ...summarise(found.commitment, context.timeZone),
        why: found.commitment.why,
        created: found.commitment.created_at.toISOString(),
      },
      history: found.events.map((event) => ({
        at: event.at.toISOString(),
        actor: event.actor,
        kind: event.kind,
        note: event.note,
      })),
    };
  },
});

export const createCommitmentTool = tool({
  name: "create_commitment",
  description:
    "Record a new commitment. Only the title is genuinely needed — send null for anything " +
    "the owner has not told you. Do not interrogate them to fill these in.",
  parameters: z.object({
    title: z.string().describe("Short imperative description, e.g. 'Create workshop videos'."),
    why: z.string().nullable().describe("Who it is for or why it matters, if they said."),
    due_at: z
      .string()
      .nullable()
      .describe("ISO 8601 timestamp, resolved against the current date. Null if no date."),
    estimated_minutes: z
      .number()
      .int()
      .nullable()
      .describe("Rough total effort in minutes, if they gave a sense of it."),
    next_step: z.string().nullable().describe("The immediate next action, if it is obvious."),
  }),
  async execute(args, runContext?: RunContext<AgentContext>) {
    const context = contextOf(runContext);
    if (!context) return MISSING_CONTEXT;

    const title = args.title.trim();
    if (title.length === 0) {
      return { ok: false, reason: "title cannot be empty" };
    }

    const dueAt = parseInstant(args.due_at, "due_at");
    if (isFailure(dueAt)) return dueAt;

    const created = await createCommitment(context.ownerId, {
      title,
      why: args.why,
      dueAt,
      estimatedMinutes: args.estimated_minutes,
      nextStep: args.next_step,
    });
    return { ok: true, created: summarise(created, context.timeZone) };
  },
});

export const updateCommitmentTool = tool({
  name: "update_commitment",
  description:
    "Change a commitment: mark it done or dropped, reschedule it, or fill in a detail. " +
    "Send null for every field you are not changing.",
  parameters: z.object({
    id: z.string().describe("Commitment id from list_commitments."),
    title: z.string().nullable(),
    why: z.string().nullable(),
    status: STATUS.nullable(),
    due_at: z.string().nullable().describe("ISO 8601 timestamp, or the string 'clear' to remove the date."),
    estimated_minutes: z.number().int().nullable(),
    next_step: z.string().nullable(),
    note: z.string().nullable().describe("Why this changed, for the history log."),
  }),
  async execute(args, runContext?: RunContext<AgentContext>) {
    const context = contextOf(runContext);
    if (!context) return MISSING_CONTEXT;

    const invalid = validateId(args.id);
    if (invalid) return invalid;

    const patch: Parameters<typeof updateCommitment>[2] = {};
    if (args.title !== null) patch.title = args.title;
    if (args.why !== null) patch.why = args.why;
    if (args.status !== null) patch.status = args.status;
    if (args.estimated_minutes !== null) patch.estimatedMinutes = args.estimated_minutes;
    if (args.next_step !== null) patch.nextStep = args.next_step;

    if (args.due_at !== null) {
      if (args.due_at.trim().toLowerCase() === "clear") {
        patch.dueAt = null;
      } else {
        const dueAt = parseInstant(args.due_at, "due_at");
        if (isFailure(dueAt)) return dueAt;
        patch.dueAt = dueAt;
      }
    }

    if (Object.keys(patch).length === 0) {
      return { ok: false, reason: "nothing to change; every field was null" };
    }

    const result = await updateCommitment(context.ownerId, args.id.trim(), patch, args.note);
    if (!result) {
      return { ok: false, reason: "no commitment with that id; call list_commitments first" };
    }
    return {
      ok: true,
      changed: result.changed,
      commitment: summarise(result.commitment, context.timeZone),
    };
  },
});

export const addNoteTool = tool({
  name: "add_commitment_note",
  description:
    "Append a note to a commitment's history without changing its fields. Use for progress " +
    "updates and context worth keeping.",
  parameters: z.object({
    id: z.string().describe("Commitment id from list_commitments."),
    note: z.string().describe("What to record."),
  }),
  async execute(args, runContext?: RunContext<AgentContext>) {
    const context = contextOf(runContext);
    if (!context) return MISSING_CONTEXT;

    const invalid = validateId(args.id);
    if (invalid) return invalid;

    const ok = await addNote(context.ownerId, args.id.trim(), args.note);
    if (!ok) {
      return { ok: false, reason: "no commitment with that id; call list_commitments first" };
    }
    return { ok: true };
  },
});
