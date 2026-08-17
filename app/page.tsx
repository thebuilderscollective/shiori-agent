"use client";

import { useState } from "react";

type PingState = "idle" | "loading" | "success" | "error";

export default function Home() {
  const [state, setState] = useState<PingState>("idle");
  const [message, setMessage] = useState("Ready when you are.");

  async function ping() {
    setState("loading");
    setMessage("Sending ping…");

    try {
      const response = await fetch("/ping", { cache: "no-store" });
      const payload: unknown = await response.json();

      if (
        !response.ok ||
        typeof payload !== "object" ||
        payload === null ||
        !("message" in payload) ||
        payload.message !== "pong"
      ) {
        throw new Error("The server returned an unexpected response.");
      }

      setState("success");
      setMessage("Pong");
    } catch {
      setState("error");
      setMessage("No pong came back. Please try again.");
    }
  }

  return (
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden px-5 py-10 sm:px-8">
      <div
        aria-hidden="true"
        className="absolute -left-20 top-1/3 h-48 w-48 rounded-full border border-[#275f45]/15 sm:h-72 sm:w-72"
      />
      <div
        aria-hidden="true"
        className="absolute -right-16 top-10 h-32 w-32 rounded-full bg-[#275f45]/8 blur-2xl sm:h-52 sm:w-52"
      />

      <section className="relative w-full max-w-3xl overflow-hidden rounded-[2rem] border border-[#15241d]/12 bg-white/72 shadow-[0_28px_80px_rgb(39_95_69_/_0.14)] backdrop-blur">
        <div className="grid md:grid-cols-[1fr_1.06fr]">
          <div className="flex min-h-64 flex-col justify-between bg-[#275f45] p-7 text-[#f8f5ec] sm:p-10 md:min-h-[30rem]">
            <div className="flex items-center justify-between gap-4">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-[#c8f169]">
                Shiori / Spike 01
              </p>
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-1 text-xs">
                <span className="h-2 w-2 rounded-full bg-[#c8f169]" />
                Online
              </span>
            </div>

            <div className="mt-14 md:mt-0">
              <p className="mb-3 text-sm text-white/64">A tiny proof of connection</p>
              <h1 className="max-w-sm text-4xl font-semibold leading-[0.96] tracking-[-0.055em] sm:text-5xl">
                Send a signal.
                <br />
                Get one back.
              </h1>
            </div>
          </div>

          <div className="flex min-h-80 flex-col justify-between p-7 sm:p-10 md:min-h-[30rem]">
            <p className="max-w-sm text-sm leading-6 text-[#15241d]/62">
              This page calls the same public API that Railway serves. One click
              tests the full path from your browser to the application and back.
            </p>

            <div className="my-12 flex flex-col items-start gap-6">
              <button
                type="button"
                onClick={ping}
                disabled={state === "loading"}
                className="group inline-flex min-h-14 items-center gap-4 rounded-full bg-[#c8f169] py-2 pl-6 pr-2 font-semibold text-[#15241d] shadow-[0_10px_28px_rgb(112_151_44_/_0.22)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#d3f783] focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-[#275f45] disabled:cursor-wait disabled:opacity-65"
              >
                <span>{state === "loading" ? "Sending…" : "Ping"}</span>
                <span className="grid h-10 w-10 place-items-center rounded-full bg-[#15241d] text-xl text-white transition group-hover:translate-x-0.5">
                  →
                </span>
              </button>

              <div
                role="status"
                aria-live="polite"
                className="min-h-16 border-l-2 border-[#275f45]/18 pl-4"
              >
                <p className="font-mono text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-[#275f45]/58">
                  Response
                </p>
                <p
                  className={`mt-1 text-xl font-medium ${
                    state === "error" ? "text-red-700" : "text-[#15241d]"
                  }`}
                >
                  {message}
                </p>
              </div>
            </div>

            <div className="flex items-end justify-between gap-6 border-t border-[#15241d]/10 pt-5 text-xs text-[#15241d]/48">
              <span>GET /ping</span>
              <span className="font-mono">200 · JSON</span>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
