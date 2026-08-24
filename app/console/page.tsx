"use client";

import { useState } from "react";

type Turn = { role: "you" | "shiori"; text: string };

export default function Console() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  // Threads are reset deliberately rather than per page load — when iterating on the
  // prompt you usually want to keep the history you were just building.
  const [chatId, setChatId] = useState("console");

  function newThread() {
    setChatId(`console-${Date.now().toString(36)}`);
    setTurns([]);
  }

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;

    setDraft("");
    setTurns((prior) => [...prior, { role: "you", text }]);
    setBusy(true);

    try {
      const response = await fetch("/api/console", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, chatId }),
      });
      const payload: { reply?: string; error?: string } = await response.json();
      setTurns((prior) => [
        ...prior,
        { role: "shiori", text: payload.reply ?? `⚠ ${payload.error ?? "Request failed."}` },
      ]);
    } catch {
      setTurns((prior) => [...prior, { role: "shiori", text: "⚠ Could not reach the server." }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-5 px-5 py-10">
      <header>
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-[#275f45]">
          Shiori / dev console
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#15241d]">
          Same agent, no Telegram
        </h1>
        <p className="mt-2 text-sm text-[#15241d]/60">
          Talks to the same <code className="font-mono text-xs">runTurn()</code> the webhook
          uses, on thread <code className="font-mono text-xs">{chatId}</code>. Writes to the
          real commitment store.
        </p>
        <button
          type="button"
          onClick={newThread}
          className="mt-3 rounded-full border border-[#15241d]/15 px-3 py-1 text-xs font-medium text-[#15241d]/70 hover:border-[#275f45]/40"
        >
          New thread
        </button>
      </header>

      <div className="flex flex-1 flex-col gap-3">
        {turns.length === 0 && (
          <p className="rounded-xl border border-dashed border-[#15241d]/15 p-4 text-sm text-[#15241d]/45">
            Try: “what are my active commitments?” · “I need to create some videos for the
            workshop by next Friday” · “do I have two 60-minute blocks?”
          </p>
        )}
        {turns.map((turn, index) => (
          <div
            key={index}
            className={
              turn.role === "you"
                ? "self-end rounded-2xl rounded-br-sm bg-[#275f45] px-4 py-2.5 text-sm text-white max-w-[85%] whitespace-pre-wrap"
                : "self-start rounded-2xl rounded-bl-sm bg-[#15241d]/6 px-4 py-2.5 text-sm text-[#15241d] max-w-[85%] whitespace-pre-wrap"
            }
          >
            {turn.text}
          </div>
        ))}
        {busy && (
          <div className="self-start rounded-2xl bg-[#15241d]/6 px-4 py-2.5 text-sm text-[#15241d]/50">
            thinking…
          </div>
        )}
      </div>

      <div className="sticky bottom-4 flex gap-2">
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          rows={2}
          placeholder="Message Shiori…"
          className="flex-1 resize-none rounded-2xl border border-[#15241d]/15 bg-white px-4 py-3 text-sm outline-none focus:border-[#275f45]"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || draft.trim().length === 0}
          className="self-end rounded-full bg-[#c8f169] px-5 py-3 text-sm font-semibold text-[#15241d] disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </main>
  );
}
