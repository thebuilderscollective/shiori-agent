import { partsInZone, startOfLocalDay, addDays, zonedTimeToUtc } from "@/lib/time";

export type BusyInterval = {
  start: Date;
  end: Date;
  /** Absent when the source only exposes free/busy rather than event details. */
  title?: string;
};

export type FreeBlock = { start: Date; end: Date };

export type CalendarKind = "fake" | "google" | "disconnected";

export interface CalendarPort {
  /** How the agent should describe this calendar's provenance. */
  readonly kind: CalendarKind;
  listBusy(range: { start: Date; end: Date }): Promise<BusyInterval[]>;
}

export type WorkingHours = {
  /** Local hour the working day opens, e.g. 9 for 09:00. */
  startHour: number;
  endHour: number;
  /** ISO weekdays that count as working days: 1 = Monday ... 7 = Sunday. */
  days: number[];
};

export const DEFAULT_WORKING_HOURS: WorkingHours = {
  startHour: 9,
  endHour: 18,
  days: [1, 2, 3, 4, 5],
};

function merge(intervals: BusyInterval[]): FreeBlock[] {
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: FreeBlock[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start.getTime() <= last.end.getTime()) {
      if (interval.end.getTime() > last.end.getTime()) last.end = interval.end;
    } else {
      merged.push({ start: new Date(interval.start), end: new Date(interval.end) });
    }
  }
  return merged;
}

/**
 * Gap-finding lives here, in TypeScript, deliberately. The model decides *to ask* about
 * capacity; it must never be the thing doing interval arithmetic.
 */
export function findFreeBlocks(options: {
  busy: BusyInterval[];
  searchStart: Date;
  searchEnd: Date;
  durationMinutes: number;
  count: number;
  timeZone: string;
  workingHours?: WorkingHours;
  /** Don't offer a block starting sooner than this many minutes from now. */
  leadTimeMinutes?: number;
  now?: Date;
}): FreeBlock[] {
  const {
    busy,
    searchStart,
    searchEnd,
    durationMinutes,
    count,
    timeZone,
    workingHours = DEFAULT_WORKING_HOURS,
    leadTimeMinutes = 30,
    now = new Date(),
  } = options;

  // Round up to a clean quarter hour: "16:45–17:45" is a usable suggestion,
  // "16:32:09–17:32:09" is an artefact of when the question happened to be asked.
  const QUARTER_HOUR = 15 * 60_000;
  const earliest = new Date(
    Math.ceil(
      Math.max(searchStart.getTime(), now.getTime() + leadTimeMinutes * 60_000) / QUARTER_HOUR,
    ) * QUARTER_HOUR,
  );
  if (earliest >= searchEnd) return [];

  const merged = merge(busy);
  const found: FreeBlock[] = [];
  const durationMs = durationMinutes * 60_000;

  let cursorDay = startOfLocalDay(earliest, timeZone);
  const guard = 400; // ~13 months of days; a hard stop, never expected to be reached

  for (let i = 0; i < guard && cursorDay < searchEnd; i += 1) {
    const p = partsInZone(cursorDay, timeZone);
    if (!workingHours.days.includes(p.weekday)) {
      cursorDay = addDays(cursorDay, 1);
      continue;
    }

    const dayOpen = zonedTimeToUtc(p.year, p.month, p.day, workingHours.startHour, 0, timeZone);
    const dayClose = zonedTimeToUtc(p.year, p.month, p.day, workingHours.endHour, 0, timeZone);

    const windowStart = new Date(Math.max(dayOpen.getTime(), earliest.getTime()));
    const windowEnd = new Date(Math.min(dayClose.getTime(), searchEnd.getTime()));

    // Free gaps inside this day's working window.
    const gaps: FreeBlock[] = [];
    let cursor = windowStart;
    for (const interval of merged) {
      if (interval.end <= cursor) continue;
      if (interval.start >= windowEnd) break;
      if (interval.start > cursor) {
        gaps.push({ start: cursor, end: new Date(Math.min(interval.start.getTime(), windowEnd.getTime())) });
      }
      if (interval.end > cursor) cursor = interval.end;
    }
    if (cursor < windowEnd) gaps.push({ start: cursor, end: windowEnd });

    // A gap long enough for several blocks really does hold several blocks — say so.
    for (const gap of gaps) {
      let blockStart = gap.start.getTime();
      while (gap.end.getTime() - blockStart >= durationMs) {
        found.push({ start: new Date(blockStart), end: new Date(blockStart + durationMs) });
        if (found.length >= count) return found;
        blockStart += durationMs;
      }
    }

    cursorDay = addDays(cursorDay, 1);
  }

  return found;
}
