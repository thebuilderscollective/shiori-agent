import { env } from "@/lib/env";
import { connectionStatus } from "@/lib/google/repository";
import type { BusyInterval, CalendarPort } from "@/lib/ports/calendar";
import { FakeCalendar } from "@/lib/ports/calendar-fake";
import { CalendarUnavailableError, GoogleCalendar } from "@/lib/ports/calendar-google";

/**
 * Everything a tool needs that the model must never supply. Tools read `ownerId` from
 * here rather than taking it as an argument — an argument the model can get wrong is an
 * argument the model will get wrong.
 */
export type AgentContext = {
  ownerId: string;
  chatId: string;
  timeZone: string;
  now: Date;
  calendar: CalendarPort;
  /**
   * The compiled system prompt. Resolved from Langfuse before the run starts rather than
   * inside the Agent's `instructions` callback, so the prompt version is known in time to
   * be attached to the trace and to every generation in it.
   */
  instructions: string;
};

/** What is available before the prompt has been resolved. */
export type AgentContextBase = Omit<AgentContext, "instructions">;

/**
 * Stands in when Google is the configured source but there is no usable connection.
 *
 * Deliberately *not* a silent fall back to the fake calendar: that would have the agent
 * present a sample week as the owner's real availability. Every read fails loudly, the
 * tools turn that into a recoverable message, and the instructions tell the agent to say
 * the calendar is disconnected.
 */
class DisconnectedCalendar implements CalendarPort {
  readonly kind = "disconnected" as const;

  async listBusy(): Promise<BusyInterval[]> {
    throw new CalendarUnavailableError("Google Calendar is not connected.");
  }
}

export async function buildCalendar(ownerId: string, timeZone: string): Promise<CalendarPort> {
  if (env.calendarMode !== "google") return new FakeCalendar(timeZone);

  const status = await connectionStatus(ownerId);
  return status.state === "connected"
    ? new GoogleCalendar(ownerId)
    : new DisconnectedCalendar();
}
