import { tool, type RunContext } from "@openai/agents";
import { z } from "zod";

import type { AgentContext } from "@/lib/agent/context";
import { MISSING_CONTEXT, contextOf, isFailure, parseInstant } from "@/lib/agent/tools/shared";
import { DEFAULT_WORKING_HOURS, findFreeBlocks } from "@/lib/ports/calendar";
import { CalendarUnavailableError } from "@/lib/ports/calendar-google";
import { addDays, formatDateForOwner, formatTimeForOwner } from "@/lib/time";

const MAX_RANGE_DAYS = 60;

const NOT_CONNECTED = {
  ok: false as const,
  reason:
    "the calendar is not connected, so there is no availability to read. Tell the owner " +
    "plainly that you cannot see their calendar and that they need to reconnect it from the " +
    "dashboard. Do not guess at their availability.",
};

function resolveRange(
  startArg: string | null,
  endArg: string | null,
  now: Date,
  defaultDays: number,
) {
  const start = parseInstant(startArg, "search_start");
  if (isFailure(start)) return start;
  const end = parseInstant(endArg, "search_end");
  if (isFailure(end)) return end;

  const from = start ?? now;
  const to = end ?? addDays(from, defaultDays);
  if (to <= from) {
    return { ok: false as const, reason: "the end of the range must be after the start" };
  }
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) {
    return {
      ok: false as const,
      reason: `that range is longer than ${MAX_RANGE_DAYS} days; ask about a narrower window`,
    };
  }
  return { from, to };
}

export const listCalendarEventsTool = tool({
  name: "list_calendar_events",
  description:
    "What is already on the calendar in a time range. Use this when the owner asks what " +
    "their day or week looks like. For 'do I have time for X', use find_free_blocks instead.",
  parameters: z.object({
    start: z.string().nullable().describe("ISO 8601 start of the range. Null means now."),
    end: z.string().nullable().describe("ISO 8601 end of the range. Null means seven days out."),
  }),
  async execute(args, runContext?: RunContext<AgentContext>) {
    const context = contextOf(runContext);
    if (!context) return MISSING_CONTEXT;

    const range = resolveRange(args.start, args.end, context.now, 7);
    if ("ok" in range) return range;

    let busy;
    try {
      busy = await context.calendar.listBusy({ start: range.from, end: range.to });
    } catch (error) {
      if (error instanceof CalendarUnavailableError) return NOT_CONNECTED;
      throw error;
    }
    return {
      ok: true,
      source: context.calendar.kind,
      range: {
        from: formatDateForOwner(range.from, context.timeZone),
        to: formatDateForOwner(range.to, context.timeZone),
      },
      events: busy.map((interval) => ({
        title: interval.title ?? "Busy",
        day: formatDateForOwner(interval.start, context.timeZone),
        from: formatTimeForOwner(interval.start, context.timeZone),
        to: formatTimeForOwner(interval.end, context.timeZone),
      })),
    };
  },
});

export const findFreeBlocksTool = tool({
  name: "find_free_blocks",
  description:
    "Find real gaps of a given length in the owner's calendar. This does the interval " +
    "arithmetic for you — never work out availability yourself. Use it before agreeing that " +
    "anything fits, and to answer questions like 'do I have two 60-minute blocks?'.",
  parameters: z.object({
    duration_minutes: z.number().int().describe("Length of one block, in minutes."),
    count: z.number().int().describe("How many such blocks are wanted."),
    search_start: z.string().nullable().describe("ISO 8601. Null means from now."),
    search_end: z
      .string()
      .nullable()
      .describe("ISO 8601. Null means fourteen days out. Use the due date when there is one."),
    working_start_hour: z
      .number()
      .int()
      .nullable()
      .describe("Local hour the working day starts. Null means 9."),
    working_end_hour: z
      .number()
      .int()
      .nullable()
      .describe("Local hour the working day ends. Null means 18."),
    include_weekends: z.boolean().nullable().describe("Null or false means weekdays only."),
  }),
  async execute(args, runContext?: RunContext<AgentContext>) {
    const context = contextOf(runContext);
    if (!context) return MISSING_CONTEXT;

    if (args.duration_minutes <= 0 || args.duration_minutes > 12 * 60) {
      return { ok: false, reason: "duration_minutes must be between 1 and 720" };
    }
    if (args.count <= 0 || args.count > 20) {
      return { ok: false, reason: "count must be between 1 and 20" };
    }

    const range = resolveRange(args.search_start, args.search_end, context.now, 14);
    if ("ok" in range) return range;

    const startHour = args.working_start_hour ?? DEFAULT_WORKING_HOURS.startHour;
    const endHour = args.working_end_hour ?? DEFAULT_WORKING_HOURS.endHour;
    if (startHour < 0 || endHour > 24 || endHour <= startHour) {
      return { ok: false, reason: "working hours must satisfy 0 <= start < end <= 24" };
    }

    let busy;
    try {
      busy = await context.calendar.listBusy({ start: range.from, end: range.to });
    } catch (error) {
      if (error instanceof CalendarUnavailableError) return NOT_CONNECTED;
      throw error;
    }
    const blocks = findFreeBlocks({
      busy,
      searchStart: range.from,
      searchEnd: range.to,
      durationMinutes: args.duration_minutes,
      count: args.count,
      timeZone: context.timeZone,
      workingHours: {
        startHour,
        endHour,
        days: args.include_weekends ? [1, 2, 3, 4, 5, 6, 7] : DEFAULT_WORKING_HOURS.days,
      },
      now: context.now,
    });

    const rendered = blocks.map((block) => ({
      day: formatDateForOwner(block.start, context.timeZone),
      from: formatTimeForOwner(block.start, context.timeZone),
      to: formatTimeForOwner(block.end, context.timeZone),
      start_iso: block.start.toISOString(),
    }));

    return {
      ok: true,
      source: context.calendar.kind,
      requested: { duration_minutes: args.duration_minutes, count: args.count },
      found: blocks.length,
      enough: blocks.length >= args.count,
      blocks: rendered,
      searched: {
        from: formatDateForOwner(range.from, context.timeZone),
        to: formatDateForOwner(range.to, context.timeZone),
        working_hours: `${startHour}:00-${endHour}:00`,
        weekends: Boolean(args.include_weekends),
      },
      ...(blocks.length < args.count
        ? {
            shortfall_note:
              "Fewer blocks than asked for. Say so plainly, and offer either a wider window, " +
              "shorter blocks, or dropping something else.",
          }
        : {}),
    };
  },
});
