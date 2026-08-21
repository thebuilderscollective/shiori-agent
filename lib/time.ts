/**
 * Timezone helpers built on Intl, so there is no date library in the dependency tree.
 * Everything the agent stores is UTC; everything a person reads is wall-clock local.
 */

export type ZonedParts = {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 1 = Monday ... 7 = Sunday
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const partsFormatter = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let existing = partsFormatter.get(timeZone);
  if (!existing) {
    existing = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hour12: false,
    });
    partsFormatter.set(timeZone, existing);
  }
  return existing;
}

export function partsInZone(instant: Date, timeZone: string): ZonedParts {
  const parts = new Map(
    formatter(timeZone)
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  const weekdayName = parts.get("weekday") ?? "Mon";
  return {
    year: Number(parts.get("year")),
    month: Number(parts.get("month")),
    day: Number(parts.get("day")),
    hour: Number(parts.get("hour")) % 24,
    minute: Number(parts.get("minute")),
    weekday: WEEKDAYS.indexOf(weekdayName) + 1,
  };
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const p = partsInZone(instant, timeZone);
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0);
  // Seconds are dropped above, so round the instant down to the minute before diffing.
  const flooredInstant = Math.floor(instant.getTime() / 60_000) * 60_000;
  return asIfUtc - flooredInstant;
}

/** Build the UTC instant for a local wall-clock time in `timeZone`. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  // One correction pass is enough for every real zone, including DST boundaries.
  const offset = zoneOffsetMs(new Date(guess), timeZone);
  const corrected = guess - offset;
  const refined = zoneOffsetMs(new Date(corrected), timeZone);
  return new Date(guess - refined);
}

/** "Thu 30 Jul 2026, 14:05" — how a date should be spoken back to the owner. */
export function formatForOwner(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(instant)
    .replace(",", "");
}

/** "Fri 7 Aug" — for due dates, where the time of day is noise. */
export function formatDateForOwner(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(instant);
}

export function formatTimeForOwner(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(instant);
}

export function addDays(instant: Date, days: number): Date {
  return new Date(instant.getTime() + days * 86_400_000);
}

export function startOfLocalDay(instant: Date, timeZone: string): Date {
  const p = partsInZone(instant, timeZone);
  return zonedTimeToUtc(p.year, p.month, p.day, 0, 0, timeZone);
}
