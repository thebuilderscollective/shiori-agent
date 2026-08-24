const PAPER = "#f4efe2";
const INK = "#1b1b19";
const BLUE = "#2f5fa8";
const RED = "#b23b2e";
const YELLOW = "#e8b73a";

const MESSAGES: Record<string, string> = {
  bad: "That password didn't match. Try again.",
  throttled: "Too many attempts. Wait a few minutes and try again.",
  unset: "No password is configured on this deployment.",
};

export function Login({
  error,
  usingDefault,
  tokenAvailable,
}: {
  error?: string;
  usingDefault: boolean;
  tokenAvailable: boolean;
}) {
  return (
    <div
      className="flex min-h-screen items-center justify-center px-4 py-10"
      style={{ background: "#d9d5cb", color: INK }}
    >
      <div
        className="w-full max-w-sm overflow-hidden shadow-[0_20px_60px_rgb(0_0_0_/_0.22)]"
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
          <span className="text-xs uppercase tracking-[0.18em] opacity-55">Weekly</span>
        </header>

        <div className="px-5 py-7">
          <h1 className="text-2xl font-black uppercase leading-[0.95] tracking-[-0.02em]">
            This record is private.
          </h1>
          <p className="mt-2 text-sm leading-6 opacity-70">
            Enter the dashboard password to read this week.
          </p>

          {error && MESSAGES[error] && (
            <p
              className="mt-4 border-l-2 pl-3 text-sm leading-6"
              style={{ borderColor: RED, color: RED }}
            >
              {MESSAGES[error]}
            </p>
          )}

          <form action="/api/dashboard/login" method="post" className="mt-6">
            <label
              htmlFor="password"
              className="text-[0.65rem] font-black uppercase tracking-[0.2em] opacity-55"
            >
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              className="mt-1.5 w-full border px-3 py-2.5 text-sm outline-none focus:border-current"
              style={{ background: "#fffdf7", borderColor: `${INK}44` }}
            />
            <button
              type="submit"
              className="mt-4 w-full py-2.5 text-sm font-black uppercase tracking-[0.15em]"
              style={{ background: INK, color: PAPER }}
            >
              Read the week →
            </button>
          </form>

          {usingDefault && (
            <div
              className="mt-5 border-l-2 pl-3 text-sm leading-6"
              style={{ borderColor: YELLOW }}
            >
              <p className="font-bold">Running on the built-in default password.</p>
              <p className="opacity-75">
                It&apos;s <code className="font-mono">demo-123</code>, which is published in
                the source — anyone who finds this URL can read your commitments. Set your own
                with <code className="font-mono">npm run dashboard:password</code>.
              </p>
            </div>
          )}

          {tokenAvailable && (
            <p className="mt-5 border-t pt-4 text-sm leading-6 opacity-65"
              style={{ borderColor: `${INK}22` }}>
              Or skip the password with your token link —{" "}
              <code className="font-mono text-xs">/dashboard?key=…</code>. Retrieve it with{" "}
              <code className="font-mono text-xs">grep DASHBOARD_TOKEN .env.local</code>.
            </p>
          )}
        </div>

        <footer
          className="flex items-center justify-between px-5 py-3 text-[0.68rem] uppercase tracking-[0.15em]"
          style={{ background: INK, color: PAPER }}
        >
          <span className="font-black" style={{ color: usingDefault ? YELLOW : BLUE }}>
            Evidence first.
          </span>
          <span className="opacity-55">Read-only</span>
        </footer>
      </div>
    </div>
  );
}
