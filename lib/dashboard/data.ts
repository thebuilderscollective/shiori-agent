import { query } from "@/lib/db/client";
import type { CommitmentStatus } from "@/lib/domain/commitments";
import { env } from "@/lib/env";
import { addDays, partsInZone, zonedTimeToUtc } from "@/lib/time";

/**
 * Every figure here is read straight from what the agent already stores: `commitments`,
 * the append-only `commitment_events` log, and `runs`. Nothing is inferred beyond counting
 * and comparing — if the data cannot support a statement, the view says so instead.
 */

export type LedgerEntry = {
  id: string;
  title: string;
  why: string | null;
  status: CommitmentStatus;
  dueAt: Date | null;
  nextStep: string | null;
  createdAt: Date;
  /** How many times the due date has been moved, all-time. */
  reschedules: number;
  lastEventKind: string | null;
  lastEventAt: Date | null;
  lastNote: string | null;
};

export type ActivityEntry = {
  at: Date;
  kind: string;
  actor: string;
  title: string;
  note: string | null;
};

export type WeekWindow = {
  /** 0 = the current week, -1 = last week, and so on. */
  offset: number;
  start: Date;
  end: Date;
  /** ISO week number, used only as a human label. */
  label: number;
};

export type DashboardData = {
  window: WeekWindow;
  timeZone: string;
  /** True when there is nothing stored at all, for any week. */
  cold: boolean;
  dueThisWeek: { total: number; done: number; dropped: number; stillOpen: number };
  createdThisWeek: number;
  completedThisWeek: number;
  rescheduledThisWeek: number;
  conversationTurns: number;
  overdue: LedgerEntry[];
  ledger: LedgerEntry[];
  activity: ActivityEntry[];
  /** Statements the stored data actually supports. Empty when it supports none. */
  observations: string[];
};

/** Monday 00:00 to the following Monday 00:00, in the owner's timezone. */
export function weekWindow(offset: number, timeZone: string, now = new Date()): WeekWindow {
  const parts = partsInZone(now, timeZone);
  const todayStart = zonedTimeToUtc(parts.year, parts.month, parts.day, 0, 0, timeZone);
  const monday = addDays(todayStart, -(parts.weekday - 1) + offset * 7);
  const start = (() => {
    const p = partsInZone(monday, timeZone);
    return zonedTimeToUtc(p.year, p.month, p.day, 0, 0, timeZone);
  })();
  const end = (() => {
    const p = partsInZone(addDays(start, 7), timeZone);
    return zonedTimeToUtc(p.year, p.month, p.day, 0, 0, timeZone);
  })();

  // Week label: ISO-ish week of the year, good enough as a caption.
  const jan1 = zonedTimeToUtc(partsInZone(start, timeZone).year, 1, 1, 0, 0, timeZone);
  const label = Math.floor((start.getTime() - jan1.getTime()) / (7 * 86_400_000)) + 1;

  return { offset, start, end, label };
}

type CommitmentRow = {
  id: string;
  title: string;
  why: string | null;
  status: CommitmentStatus;
  due_at: Date | null;
  next_step: string | null;
  created_at: Date;
  reschedules: string;
  last_event_kind: string | null;
  last_event_at: Date | null;
  last_note: string | null;
};

function toLedger(row: CommitmentRow): LedgerEntry {
  return {
    id: row.id,
    title: row.title,
    why: row.why,
    status: row.status,
    dueAt: row.due_at,
    nextStep: row.next_step,
    createdAt: row.created_at,
    reschedules: Number(row.reschedules ?? 0),
    lastEventKind: row.last_event_kind,
    lastEventAt: row.last_event_at,
    lastNote: row.last_note,
  };
}

const COMMITMENT_SELECT = `
  select c.*,
    (select count(*) from commitment_events e
      where e.commitment_id = c.id and e.kind = 'rescheduled') as reschedules,
    le.kind as last_event_kind,
    le.at   as last_event_at,
    (select e.note from commitment_events e
      where e.commitment_id = c.id and e.note is not null
      order by e.at desc limit 1) as last_note
  from commitments c
  left join lateral (
    select kind, at from commitment_events e
    where e.commitment_id = c.id order by e.at desc limit 1
  ) le on true
`;

export async function loadDashboard(offset: number): Promise<DashboardData> {
  const timeZone = env.ownerTimeZone;
  const window = weekWindow(offset, timeZone);
  const now = new Date();

  const [
    ledgerRows,
    dueRows,
    activityRows,
    createdRow,
    completedRow,
    rescheduledRow,
    turnsRow,
    totalsRow,
  ] = await Promise.all([
    query<CommitmentRow>(
      `${COMMITMENT_SELECT}
       order by
         case c.status when 'active' then 0 when 'paused' then 1 when 'done' then 2 else 3 end,
         c.due_at nulls last, c.created_at`,
    ),
    query<CommitmentRow>(
      `${COMMITMENT_SELECT} where c.due_at >= $1 and c.due_at < $2`,
      [window.start, window.end],
    ),
    query<{ at: Date; kind: string; actor: string; title: string; note: string | null }>(
      `select e.at, e.kind, e.actor, c.title, e.note
       from commitment_events e join commitments c on c.id = e.commitment_id
       where e.at >= $1 and e.at < $2
       order by e.at desc limit 40`,
      [window.start, window.end],
    ),
    query<{ n: string }>(
      `select count(*) as n from commitments where created_at >= $1 and created_at < $2`,
      [window.start, window.end],
    ),
    query<{ n: string }>(
      `select count(distinct e.commitment_id) as n from commitment_events e
       join commitments c on c.id = e.commitment_id
       where e.kind = 'status_changed' and c.status = 'done' and e.at >= $1 and e.at < $2`,
      [window.start, window.end],
    ),
    query<{ n: string }>(
      `select count(*) as n from commitment_events
       where kind = 'rescheduled' and at >= $1 and at < $2`,
      [window.start, window.end],
    ),
    query<{ n: string }>(
      `select count(*) as n from runs where started_at >= $1 and started_at < $2`,
      [window.start, window.end],
    ),
    query<{ commitments: string; events: string }>(
      `select (select count(*) from commitments) as commitments,
              (select count(*) from commitment_events) as events`,
    ),
  ]);

  const ledger = ledgerRows.map(toLedger);
  const due = dueRows.map(toLedger);

  const dueThisWeek = {
    total: due.length,
    done: due.filter((entry) => entry.status === "done").length,
    dropped: due.filter((entry) => entry.status === "dropped").length,
    stillOpen: due.filter((entry) => entry.status === "active" || entry.status === "paused").length,
  };

  const overdue = ledger.filter(
    (entry) => entry.status === "active" && entry.dueAt !== null && entry.dueAt < now,
  );

  return {
    window,
    timeZone,
    cold: Number(totalsRow[0]?.commitments ?? 0) === 0,
    dueThisWeek,
    createdThisWeek: Number(createdRow[0]?.n ?? 0),
    completedThisWeek: Number(completedRow[0]?.n ?? 0),
    rescheduledThisWeek: Number(rescheduledRow[0]?.n ?? 0),
    conversationTurns: Number(turnsRow[0]?.n ?? 0),
    overdue,
    ledger,
    activity: activityRows,
    observations: observationsFor(ledger, due, overdue),
  };
}

/**
 * Only statements the rows can actually carry. The mockup this view is modelled on shows
 * pattern inference over check-in times; we do not record check-ins, so that panel would
 * have to be invented. It is left out, and the "not enough history" state says why.
 */
function observationsFor(
  ledger: LedgerEntry[],
  due: LedgerEntry[],
  overdue: LedgerEntry[],
): string[] {
  const found: string[] = [];
  const finished = ledger.filter((entry) => entry.status === "done");

  if (finished.length >= 3) {
    const withDate = finished.filter((entry) => entry.dueAt !== null).length;
    const openWithDate = ledger.filter(
      (entry) => entry.status === "active" && entry.dueAt !== null,
    ).length;
    const openTotal = ledger.filter((entry) => entry.status === "active").length;
    if (withDate / finished.length > 0.7 && openTotal > 0 && openWithDate / openTotal < 0.7) {
      found.push(
        `${withDate} of ${finished.length} completed commitments had a due date, but only ` +
          `${openWithDate} of ${openTotal} open ones do.`,
      );
    }
  }

  const moved = ledger.filter((entry) => entry.reschedules >= 2);
  if (moved.length > 0) {
    found.push(
      `${moved.length === 1 ? "One commitment has" : `${moved.length} commitments have`} been ` +
        `rescheduled two or more times: ${moved.map((entry) => entry.title).join(", ")}.`,
    );
  }

  if (overdue.length > 0) {
    found.push(
      `${overdue.length} commitment${overdue.length === 1 ? "" : "s"} ${overdue.length === 1 ? "is" : "are"} ` +
        `past ${overdue.length === 1 ? "its" : "their"} due date and still open.`,
    );
  }

  if (due.length >= 3 && due.length === due.filter((e) => e.dueAt !== null).length) {
    const clustered = new Map<string, number>();
    for (const entry of due) {
      if (!entry.dueAt) continue;
      const key = entry.dueAt.toISOString().slice(0, 10);
      clustered.set(key, (clustered.get(key) ?? 0) + 1);
    }
    const worst = [...clustered.entries()].sort((a, b) => b[1] - a[1])[0];
    if (worst && worst[1] >= 3) {
      found.push(`${worst[1]} of this week's commitments land on the same day.`);
    }
  }

  return found;
}
