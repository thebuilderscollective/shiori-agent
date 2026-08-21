import type { BusyInterval, CalendarPort } from "@/lib/ports/calendar";
import { addDays, partsInZone, startOfLocalDay, zonedTimeToUtc } from "@/lib/time";

type DayRule = { fromHour: number; fromMinute: number; toHour: number; toMinute: number; title: string };

/**
 * A plausible working week, generated relative to whatever day is being asked about
 * rather than pinned to fixed dates — a fixed fixture goes stale and starts answering
 * every availability question with "you're completely free".
 *
 * Deterministic for a given date, so evals can assert on exact blocks.
 */
const RULES: Record<number, DayRule[]> = {
  1: [
    { fromHour: 9, fromMinute: 30, toHour: 10, toMinute: 0, title: "Standup" },
    { fromHour: 11, fromMinute: 0, toHour: 12, toMinute: 0, title: "Weekly planning" },
    { fromHour: 12, fromMinute: 30, toHour: 13, toMinute: 30, title: "Lunch" },
    { fromHour: 15, fromMinute: 0, toHour: 16, toMinute: 0, title: "1:1" },
  ],
  2: [
    { fromHour: 9, fromMinute: 30, toHour: 10, toMinute: 0, title: "Standup" },
    { fromHour: 12, fromMinute: 30, toHour: 13, toMinute: 30, title: "Lunch" },
    { fromHour: 14, fromMinute: 0, toHour: 15, toMinute: 30, title: "Client review" },
  ],
  3: [
    { fromHour: 9, fromMinute: 30, toHour: 10, toMinute: 0, title: "Standup" },
    { fromHour: 12, fromMinute: 30, toHour: 13, toMinute: 30, title: "Lunch" },
    { fromHour: 14, fromMinute: 0, toHour: 17, toMinute: 0, title: "Workshop prep (blocked)" },
  ],
  4: [
    { fromHour: 9, fromMinute: 30, toHour: 10, toMinute: 0, title: "Standup" },
    { fromHour: 11, fromMinute: 30, toHour: 12, toMinute: 30, title: "Design review" },
    { fromHour: 12, fromMinute: 30, toHour: 13, toMinute: 30, title: "Lunch" },
  ],
  5: [
    { fromHour: 9, fromMinute: 30, toHour: 10, toMinute: 0, title: "Standup" },
    { fromHour: 12, fromMinute: 30, toHour: 13, toMinute: 30, title: "Lunch" },
    { fromHour: 16, fromMinute: 0, toHour: 17, toMinute: 0, title: "Week wrap-up" },
  ],
};

export class FakeCalendar implements CalendarPort {
  readonly kind = "fake" as const;

  constructor(private readonly timeZone: string) {}

  async listBusy(range: { start: Date; end: Date }): Promise<BusyInterval[]> {
    const busy: BusyInterval[] = [];
    let day = startOfLocalDay(range.start, this.timeZone);

    for (let i = 0; i < 120 && day < range.end; i += 1) {
      const p = partsInZone(day, this.timeZone);
      for (const rule of RULES[p.weekday] ?? []) {
        const start = zonedTimeToUtc(p.year, p.month, p.day, rule.fromHour, rule.fromMinute, this.timeZone);
        const end = zonedTimeToUtc(p.year, p.month, p.day, rule.toHour, rule.toMinute, this.timeZone);
        if (end > range.start && start < range.end) {
          busy.push({ start, end, title: rule.title });
        }
      }
      day = addDays(day, 1);
    }

    return busy.sort((a, b) => a.start.getTime() - b.start.getTime());
  }
}
