import type { AgentContextBase } from "@/lib/agent/context";
import { listCommitments } from "@/lib/domain/commitments";
import { resolvePrompt, type ResolvedPrompt } from "@/lib/observability/prompt";
import { formatDateForOwner, formatForOwner } from "@/lib/time";

const CALENDAR_NOTES: Record<string, string> = {
  fake: `
Calendar note: the calendar connected right now is a PLACEHOLDER with a plausible sample
week in it, not this person's real calendar. Availability answers are still real arithmetic
over that sample. The first time in a conversation that you use calendar data, mention in
passing that it is placeholder data. Do not repeat the caveat every message.`,

  disconnected: `
Calendar note: their Google Calendar is NOT connected, so you cannot see their availability
at all. If they ask about free time, say plainly that the calendar isn't connected and that
they can connect it from the dashboard. Never estimate or invent availability.`,

  // Connected to the real thing: no caveat needed, and none should be volunteered.
  google: "",
};

/**
 * Renders the active commitments the agent should already know about. Costs ~150 tokens
 * and removes a `list_commitments` round trip from most turns, while leaving the tool
 * available for detail.
 */
async function commitmentSnapshot(context: AgentContextBase): Promise<string> {
  const commitments = await listCommitments(context.ownerId, { status: "active" });
  if (commitments.length === 0) return "Active commitments: none on record yet.";

  const shown = commitments.slice(0, 10);
  const lines = shown.map((commitment) => {
    const due = commitment.due_at
      ? `due ${formatDateForOwner(commitment.due_at, context.timeZone)}`
      : "no date";
    return `- ${commitment.title} (${due})`;
  });

  const more =
    commitments.length > shown.length
      ? [`(${commitments.length - shown.length} more — use list_commitments to see them all.)`]
      : [];

  return [`Active commitments (${commitments.length}):`, ...lines, ...more].join("\n");
}

/**
 * The prompt comes from Langfuse (label `production`) so it can be edited without a
 * deploy, and falls back to the in-code template when Langfuse is unreachable. The
 * returned link is attached to generations so the UI shows which version produced a reply.
 */
export async function buildInstructions(context: AgentContextBase): Promise<ResolvedPrompt> {
  return resolvePrompt({
    calendar_note: CALENDAR_NOTES[context.calendar.kind] ?? "",
    current_datetime: formatForOwner(context.now, context.timeZone),
    timezone: context.timeZone,
    active_commitments: await commitmentSnapshot(context),
  });
}
