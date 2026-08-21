import { accessTokenFor, forgetCachedToken, markRevoked } from "@/lib/google/repository";
import type { BusyInterval, CalendarPort } from "@/lib/ports/calendar";

/**
 * Real Google Calendar, read-only.
 *
 * Uses `events.list` rather than `freeBusy` because we hold `calendar.events.readonly`, and
 * having the event titles makes "what does my week look like" answerable instead of a wall
 * of anonymous busy blocks. Availability arithmetic still happens in `findFreeBlocks`.
 */
export class GoogleCalendar implements CalendarPort {
  readonly kind = "google" as const;

  constructor(private readonly ownerId: string) {}

  async listBusy(range: { start: Date; end: Date }): Promise<BusyInterval[]> {
    const token = await accessTokenFor(this.ownerId);
    if (!token) {
      // The caller decides what to do; the agent must not silently treat "no access" as
      // "no meetings", which would invent availability out of thin air.
      throw new CalendarUnavailableError("Google Calendar is not connected.");
    }

    const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    url.searchParams.set("timeMin", range.start.toISOString());
    url.searchParams.set("timeMax", range.end.toISOString());
    url.searchParams.set("singleEvents", "true"); // expand recurrences
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("maxResults", "250");

    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });

    if (response.status === 401) {
      forgetCachedToken(this.ownerId);
      await markRevoked(this.ownerId, "Google returned 401 for the calendar request");
      throw new CalendarUnavailableError("Google rejected the stored credentials.");
    }
    if (!response.ok) {
      throw new CalendarUnavailableError(`Google Calendar request failed: HTTP ${response.status}`);
    }

    const payload = (await response.json()) as { items?: GoogleEvent[] };
    return (payload.items ?? []).flatMap(toBusy).sort(
      (a, b) => a.start.getTime() - b.start.getTime(),
    );
  }
}

export class CalendarUnavailableError extends Error {}

type GoogleEvent = {
  summary?: string;
  status?: string;
  transparency?: string;
  eventType?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
};

function toBusy(event: GoogleEvent): BusyInterval[] {
  if (event.status === "cancelled") return [];

  // "Free"-marked events are on the calendar but explicitly not blocking.
  if (event.transparency === "transparent") return [];

  // All-day entries are usually informational — birthdays, travel notes, out-of-office
  // markers. Treating them as busy would wrongly wipe out whole days of availability.
  if (!event.start?.dateTime || !event.end?.dateTime) return [];

  // An invitation the owner declined does not occupy their time.
  const self = event.attendees?.find((attendee) => attendee.self);
  if (self?.responseStatus === "declined") return [];

  const start = new Date(event.start.dateTime);
  const end = new Date(event.end.dateTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return [];

  return [{ start, end, title: event.summary ?? "Busy" }];
}
