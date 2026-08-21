import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { Login } from "@/app/dashboard/login";
import {
  SESSION_COOKIE,
  TOKEN_COOKIE,
  dashboardConfigured,
  sessionValid,
  tokenConfigured,
  tokenValid,
  usingDefaultPassword,
} from "@/lib/dashboard/auth";
import { loadDashboard, type LedgerEntry } from "@/lib/dashboard/data";
import { ensureOwner } from "@/lib/domain/commitments";
import { env } from "@/lib/env";
import { connectionStatus } from "@/lib/google/repository";
import { formatDateForOwner, formatTimeForOwner } from "@/lib/time";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PAPER = "#f4efe2";
const INK = "#1b1b19";
const BLUE = "#2f5fa8";
const RED = "#b23b2e";
const YELLOW = "#e8b73a";

const STATUS_STYLE: Record<LedgerEntry["status"], { label: string; bg: string; fg: string }> = {
  done: { label: "✓ DONE", bg: INK, fg: PAPER },
  active: { label: "OPEN", bg: "transparent", fg: INK },
  paused: { label: "↑ PAUSED", bg: YELLOW, fg: INK },
  dropped: { label: "— DROPPED", bg: RED, fg: "#fff" },
};

const EVENT_LABEL: Record<string, string> = {
  created: "Recorded a new commitment",
  status_changed: "Changed status",
  rescheduled: "Moved the due date",
  updated: "Filled in a detail",
  noted: "Logged a note",
};

function headline(data: Awaited<ReturnType<typeof loadDashboard>>): string {
  const { dueThisWeek: d } = data;
  if (data.cold) return "There isn't enough history yet.";
  if (d.total === 0) return "Nothing was due this week.";

  if (d.total === 1) {
    if (d.done === 1) return "The one commitment due this week was completed.";
    if (d.dropped === 1) return "The one commitment due this week was dropped.";
    return "One commitment was due this week, and it's still open.";
  }

  if (d.done === d.total) return `All ${spell(d.total)} commitments were completed.`;
  if (d.done === 0) return `None of the ${spell(d.total)} commitments due were completed.`;
  return `${capitalise(spell(d.done))} of ${spell(d.total)} commitments were completed.`;
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
function spell(n: number): string {
  return n <= 10 ? WORDS[n] : String(n);
}
function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const GOOGLE_MESSAGES: Record<string, string> = {
  connected: "Connected. The agent is now reading your real calendar.",
  denied: "You declined the consent screen — nothing was changed.",
  state: "That callback didn't match a flow started here. Try connecting again.",
  nocode: "Google didn't return an authorisation code. Try again.",
  wrong_account: "That Google account isn't the configured owner, so it was rejected.",
  no_refresh_token: "Google didn't issue a refresh token. Revoke this app's access in your Google account, then reconnect.",
  missing_scopes: "The calendar permissions weren't granted, so nothing was saved.",
  failed: "The connection failed. Check the service logs.",
};

function googleMessage(code: string | undefined): string | null {
  return code ? (GOOGLE_MESSAGES[code] ?? null) : null;
}

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; error?: string; google?: string }>;
}) {
  const params = await searchParams;

  // With neither a password nor a token configured, the route does not exist.
  if (!dashboardConfigured()) notFound();

  const store = await cookies();
  const authorised =
    tokenValid(store.get(TOKEN_COOKIE)?.value) ||
    sessionValid(store.get(SESSION_COOKIE)?.value);

  if (!authorised) {
    return (
      <Login
        error={params.error}
        usingDefault={usingDefaultPassword()}
        tokenAvailable={tokenConfigured()}
      />
    );
  }

  const offset = Math.min(0, Math.max(-52, Number(params.week ?? 0) || 0));
  const data = await loadDashboard(offset);

  const owner = await ensureOwner(env.telegramOwnerUserId, env.ownerTimeZone);
  const calendar = await connectionStatus(owner.id);
  const { window: win, timeZone } = data;

  const rangeLabel = `${formatDateForOwner(win.start, timeZone)} – ${formatDateForOwner(
    new Date(win.end.getTime() - 1),
    timeZone,
  )}`;

  return (
    <div
      className="min-h-screen px-3 py-5 sm:px-6 sm:py-8"
      style={{ background: "#d9d5cb", color: INK }}
    >
      <div
        className="mx-auto max-w-3xl overflow-hidden shadow-[0_20px_60px_rgb(0_0_0_/_0.22)]"
        style={{ background: PAPER }}
      >
        {/* ── masthead ─────────────────────────────────────────────── */}
        <header
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
          style={{ background: INK, color: PAPER }}
        >
          <div className="flex items-baseline gap-3">
            <span
              className="px-1.5 py-0.5 text-sm font-black"
              style={{ background: YELLOW, color: INK }}
            >
              栞
            </span>
            <span className="text-sm font-black uppercase tracking-[0.18em]">Shiori</span>
            <span className="text-xs uppercase tracking-[0.18em] opacity-55">
              Weekly / {String(win.label).padStart(2, "0")}
            </span>
          </div>
          <nav className="flex items-center gap-1.5 text-xs">
            <a
              href={`/dashboard?week=${offset - 1}`}
              className="border border-white/25 px-2.5 py-1 uppercase tracking-wider hover:bg-white/10"
            >
              ← Earlier
            </a>
            {offset < 0 ? (
              <a
                href={`/dashboard?week=${offset + 1}`}
                className="border border-white/25 px-2.5 py-1 uppercase tracking-wider hover:bg-white/10"
              >
                Later →
              </a>
            ) : (
              <span className="border border-white/10 px-2.5 py-1 uppercase tracking-wider opacity-35">
                Later →
              </span>
            )}
          </nav>
        </header>

        <div
          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b px-5 py-2.5 text-xs"
          style={{ background: "#efe6cf", borderColor: `${INK}22` }}
        >
          <span className="px-1.5 py-0.5 text-[0.65rem] font-black uppercase tracking-wider"
            style={{ background: RED, color: "#fff" }}>
            Live
          </span>
          <span className="font-bold">{rangeLabel}</span>
          <span className="opacity-60">Your own recorded commitments · {timeZone}</span>
        </div>

        {/* ── headline + outcome ───────────────────────────────────── */}
        <div className="grid md:grid-cols-[1.35fr_1fr]">
          <section className="border-b px-5 py-6 md:border-r" style={{ borderColor: `${INK}1f` }}>
            <p className="mb-3 border-b pb-1.5 text-[0.65rem] font-black uppercase tracking-[0.2em]"
              style={{ borderColor: `${INK}33` }}>
              Weekly field note
            </p>
            <h1 className="text-[2rem] font-black uppercase leading-[0.92] tracking-[-0.03em] sm:text-[2.6rem]">
              {headline(data)}
            </h1>
            <p className="mt-4 max-w-md text-sm leading-6 opacity-70">
              {data.cold
                ? "No commitments have been recorded yet. Talk to the bot on Telegram and this page fills itself in."
                : `${data.createdThisWeek} recorded, ${data.completedThisWeek} completed, and ${data.rescheduledThisWeek} due dates moved across ${data.conversationTurns} message${data.conversationTurns === 1 ? "" : "s"} this week.`}
            </p>
          </section>

          <section className="border-b px-5 py-6" style={{ background: BLUE, color: "#fff", borderColor: `${INK}1f` }}>
            <p className="text-[0.65rem] font-black uppercase tracking-[0.2em] opacity-70">
              Weekly outcome
            </p>
            <p className="mt-1 text-3xl font-black uppercase tracking-tight">
              {data.dueThisWeek.done} of {data.dueThisWeek.total} done
            </p>
            <div className="mt-4 space-y-1.5 text-sm">
              {[
                ["✓ Completed", data.dueThisWeek.done],
                ["Still open", data.dueThisWeek.stillOpen],
                ["— Dropped", data.dueThisWeek.dropped],
              ].map(([label, value]) => (
                <div key={String(label)} className="flex justify-between border-b border-white/20 pb-1">
                  <span className="opacity-85">{label}</span>
                  <span className="font-black">{value}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[0.68rem] uppercase tracking-wider opacity-60">
              Commitments whose due date falls in this week
            </p>
          </section>
        </div>

        {/* ── evidence + activity ──────────────────────────────────── */}
        <div className="grid md:grid-cols-2">
          <section className="border-b px-5 py-6 md:border-r" style={{ borderColor: `${INK}1f` }}>
            <p className="mb-1 text-[0.65rem] font-black uppercase tracking-[0.2em] opacity-55">
              What the record shows
            </p>
            <h2 className="mb-4 text-lg font-black uppercase tracking-tight">
              {data.observations.length > 0 ? "Evidence" : "Nothing to claim yet"}
            </h2>
            {data.observations.length > 0 ? (
              <ol className="space-y-3">
                {data.observations.map((line, index) => (
                  <li key={index} className="flex gap-3 border-t pt-2.5 text-sm leading-6"
                    style={{ borderColor: `${INK}22` }}>
                    <span className="font-black tabular-nums" style={{ color: RED }}>
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="border-l-2 pl-3 text-sm leading-6 opacity-70"
                style={{ borderColor: `${INK}33` }}>
                Not enough recorded history to say anything that would hold up. This panel only
                states what the stored commitments and their event log can support — counts,
                dates, and status changes. It stays empty rather than guessing.
              </p>
            )}

            {data.ledger.length > 0 && (
              <div className="mt-6 border-t pt-4" style={{ borderColor: `${INK}33` }}>
                <p className="mb-2 text-[0.65rem] font-black uppercase tracking-[0.2em] opacity-55">
                  All time, by the numbers
                </p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  {[
                    ["On record", data.ledger.length],
                    ["Open", data.ledger.filter((e) => e.status === "active").length],
                    ["Completed", data.ledger.filter((e) => e.status === "done").length],
                    ["Dropped", data.ledger.filter((e) => e.status === "dropped").length],
                    ["Given a due date", data.ledger.filter((e) => e.dueAt !== null).length],
                    ["Ever rescheduled", data.ledger.filter((e) => e.reschedules > 0).length],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="flex justify-between border-b pb-0.5"
                      style={{ borderColor: `${INK}15` }}>
                      <dt className="opacity-65">{label}</dt>
                      <dd className="font-black tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </section>

          <section className="border-b px-5 py-6" style={{ borderColor: `${INK}1f` }}>
            <p className="mb-1 text-[0.65rem] font-black uppercase tracking-[0.2em] opacity-55">
              Recorded activity
            </p>
            <h2 className="mb-4 text-lg font-black uppercase tracking-tight">
              This week&apos;s log
            </h2>
            {data.activity.length === 0 ? (
              <p className="text-sm opacity-60">No changes were recorded this week.</p>
            ) : (
              <ul className="space-y-2.5">
                {data.activity.slice(0, 8).map((event, index) => (
                  <li key={index} className="border-t pt-2 text-sm" style={{ borderColor: `${INK}1a` }}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-bold">{EVENT_LABEL[event.kind] ?? event.kind}</span>
                      <span className="shrink-0 text-[0.7rem] tabular-nums opacity-55">
                        {formatDateForOwner(event.at, timeZone)}{" "}
                        {formatTimeForOwner(event.at, timeZone)}
                      </span>
                    </div>
                    <div className="opacity-75">{event.title}</div>
                    {event.note && <div className="mt-0.5 text-[0.8rem] italic opacity-55">“{event.note}”</div>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* ── overdue ──────────────────────────────────────────────── */}
        {data.overdue.length > 0 && (
          <section className="border-b px-5 py-4" style={{ background: YELLOW, borderColor: `${INK}1f` }}>
            <p className="text-[0.65rem] font-black uppercase tracking-[0.2em] opacity-70">
              Past due and still open
            </p>
            <ul className="mt-2 space-y-1 text-sm font-bold">
              {data.overdue.map((entry) => (
                <li key={entry.id} className="flex flex-wrap justify-between gap-2">
                  <span>{entry.title}</span>
                  <span className="tabular-nums opacity-70">
                    was due {entry.dueAt ? formatDateForOwner(entry.dueAt, timeZone) : "—"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {usingDefaultPassword() && (
          <div
            className="border-b px-5 py-2.5 text-xs leading-5"
            style={{ background: YELLOW, borderColor: `${INK}1f` }}
          >
            <span className="font-black uppercase tracking-wider">Default password in use</span>
            <span className="opacity-80">
              {" "}— this dashboard is protected by the published default. Run{" "}
              <code className="font-mono">npm run dashboard:password</code> to set your own.
            </span>
          </div>
        )}

        {/* ── calendar connection ──────────────────────────────────── */}
        <section className="border-b px-5 py-5" style={{ borderColor: `${INK}1f` }}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[0.65rem] font-black uppercase tracking-[0.2em] opacity-55">
                Calendar source
              </p>
              <h2 className="text-lg font-black uppercase tracking-tight">
                {env.calendarMode === "fake"
                  ? "Placeholder sample week"
                  : calendar.state === "connected"
                    ? "Google Calendar, connected"
                    : calendar.state === "revoked"
                      ? "Google Calendar needs reconnecting"
                      : "Google Calendar, not connected"}
              </h2>
              <p className="mt-1 max-w-md text-sm leading-6 opacity-70">
                {env.calendarMode === "fake"
                  ? "Availability answers are real arithmetic over invented data. Set CALENDAR_MODE=google to use the real calendar."
                  : calendar.state === "connected"
                    ? `Reading ${calendar.email} read-only. Connected ${formatDateForOwner(calendar.connectedAt, timeZone)}${calendar.lastRefreshedAt ? `, token last refreshed ${formatDateForOwner(calendar.lastRefreshedAt, timeZone)}` : ""}.`
                    : calendar.state === "revoked"
                      ? `Google rejected the stored credentials${calendar.reason ? ` (${calendar.reason})` : ""}. Until you reconnect, the agent will say it cannot see your calendar rather than guess.`
                      : "The agent will say it cannot see your availability rather than invent it. Connecting is read-only: it can see busy times and event titles, and can never write to your calendar."}
              </p>
              {googleMessage(params.google) && (
                <p className="mt-3 border-l-2 pl-3 text-sm leading-6"
                  style={{ borderColor: params.google === "connected" ? BLUE : RED,
                           color: params.google === "connected" ? BLUE : RED }}>
                  {googleMessage(params.google)}
                </p>
              )}
            </div>
            {env.calendarMode === "google" && (
              <a
                href="/api/google-calendar/start"
                className="shrink-0 px-4 py-2 text-[0.7rem] font-black uppercase tracking-[0.15em]"
                style={{
                  background: calendar.state === "connected" ? "transparent" : INK,
                  color: calendar.state === "connected" ? INK : PAPER,
                  border: calendar.state === "connected" ? `1px solid ${INK}44` : "none",
                }}
              >
                {calendar.state === "connected" ? "Reconnect" : "Connect Google Calendar"}
              </a>
            )}
          </div>
        </section>

        {/* ── ledger ───────────────────────────────────────────────── */}
        <section className="px-5 py-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b pb-1.5"
            style={{ borderColor: `${INK}33` }}>
            <div>
              <p className="text-[0.65rem] font-black uppercase tracking-[0.2em] opacity-55">
                Everything on record
              </p>
              <h2 className="text-lg font-black uppercase tracking-tight">Commitment ledger</h2>
            </div>
            <span className="text-xs opacity-55">
              {data.ledger.length} record{data.ledger.length === 1 ? "" : "s"}
            </span>
          </div>

          {data.ledger.length === 0 ? (
            <p className="text-sm opacity-60">
              Nothing recorded yet. Message the bot and it will appear here.
            </p>
          ) : (
            <ol className="space-y-0">
              {data.ledger.map((entry, index) => {
                const style = STATUS_STYLE[entry.status];
                return (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-start gap-x-4 gap-y-1.5 border-t py-3 sm:flex-nowrap"
                    style={{ borderColor: `${INK}1a` }}
                  >
                    <span className="w-6 shrink-0 pt-0.5 font-black tabular-nums opacity-35">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold leading-snug">{entry.title}</p>
                      {entry.why && <p className="text-[0.8rem] opacity-60">{entry.why}</p>}
                      {entry.nextStep && (
                        <p className="text-[0.8rem] opacity-70">Next: {entry.nextStep}</p>
                      )}
                      {entry.reschedules > 0 && (
                        <p className="text-[0.75rem] font-bold uppercase tracking-wide" style={{ color: RED }}>
                          moved {entry.reschedules}×
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        className="px-2 py-0.5 text-[0.68rem] font-black uppercase tracking-wider"
                        style={{
                          background: style.bg,
                          color: style.fg,
                          border: style.bg === "transparent" ? `1px solid ${INK}44` : "none",
                        }}
                      >
                        {style.label}
                      </span>
                      <span className="text-[0.7rem] tabular-nums opacity-60">
                        {entry.dueAt ? `due ${formatDateForOwner(entry.dueAt, timeZone)}` : "no date"}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <footer
          className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[0.68rem] uppercase tracking-[0.15em]"
          style={{ background: INK, color: PAPER }}
        >
          <span className="font-black" style={{ color: YELLOW }}>
            Evidence first.
          </span>
          <span className="opacity-55">Read-only · {timeZone}</span>
        </footer>
      </div>
    </div>
  );
}
