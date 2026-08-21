import { tokenConfigured, usingDefaultPassword } from "@/lib/dashboard/auth";

export const dynamic = "force-dynamic";

const PAPER = "#f4efe2";
const INK = "#1b1b19";
const YELLOW = "#e8b73a";

export default function Home() {
  const onDefault = usingDefaultPassword();

  return (
    <div
      className="flex min-h-screen items-center justify-center px-4 py-10"
      style={{ background: "#d9d5cb", color: INK }}
    >
      <main
        className="w-full max-w-md overflow-hidden shadow-[0_20px_60px_rgb(0_0_0_/_0.22)]"
        style={{ background: PAPER }}
      >
        <header
          className="flex items-baseline gap-3 px-5 py-3"
          style={{ background: INK, color: PAPER }}
        >
          <span
            className="px-1.5 py-0.5 text-sm font-black"
            style={{ background: YELLOW, color: INK }}
          >
            栞
          </span>
          <span className="text-sm font-black uppercase tracking-[0.18em]">Shiori</span>
          <span className="text-xs uppercase tracking-[0.18em] opacity-55">
            Commitment agent
          </span>
        </header>

        <div className="px-5 py-7">
          <h1 className="text-2xl font-black uppercase leading-[0.95] tracking-[-0.02em]">
            Two ways in.
          </h1>
          <p className="mt-2 text-sm leading-6 opacity-70">
            The agent lives in Telegram. This site is the read-only weekly record.
          </p>

          <a
            href="/dashboard"
            className="mt-6 block px-4 py-3 text-center text-sm font-black uppercase tracking-[0.15em]"
            style={{ background: INK, color: PAPER }}
          >
            Open the dashboard →
          </a>
          <p className="mt-2 text-sm leading-6 opacity-70">
            Asks for the dashboard password.
            {tokenConfigured() && (
              <>
                {" "}
                You can also skip it with a token link,{" "}
                <code className="font-mono text-xs">/dashboard?key=…</code> — retrieve it with{" "}
                <code className="font-mono text-xs">grep DASHBOARD_TOKEN .env.local</code>.
              </>
            )}
          </p>

          {onDefault && (
            <div
              className="mt-4 border-l-2 pl-3 text-sm leading-6"
              style={{ borderColor: YELLOW }}
            >
              <p className="font-bold">Built-in default password in use.</p>
              <p className="opacity-75">
                It&apos;s <code className="font-mono">demo-123</code>, published in the source,
                so it keeps nobody out. Set your own with{" "}
                <code className="font-mono">npm run dashboard:password</code>.
              </p>
            </div>
          )}

          <a
            href="https://t.me/shiori_shared_bot"
            className="mt-6 block border px-4 py-3 text-center text-sm font-black uppercase tracking-[0.15em]"
            style={{ borderColor: `${INK}44` }}
          >
            Talk to the bot on Telegram →
          </a>
          <p className="mt-2 text-sm leading-6 opacity-70">
            Only the configured owner is answered; anyone else is ignored.
          </p>
        </div>

        <footer
          className="flex items-center justify-between px-5 py-3 text-[0.68rem] uppercase tracking-[0.15em]"
          style={{ background: INK, color: PAPER }}
        >
          <span className="font-black" style={{ color: YELLOW }}>
            Evidence first.
          </span>
          <a href="/health" className="opacity-55 underline underline-offset-2">
            /health
          </a>
        </footer>
      </main>
    </div>
  );
}
