import { argon2Sync, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Two ways in, both landing on the same read-only view:
 *
 * - **Password** (`DASHBOARD_PASSWORD_HASH_B64`, argon2id) → signed session cookie. What you
 *   want in a browser: nothing secret ends up in history, and it expires.
 * - **Token link** (`DASHBOARD_TOKEN` as `?key=…`) → long-lived cookie. Convenient for a
 *   bookmark or a script, at the cost of the secret sitting in the URL once.
 *
 * If neither variable is configured the dashboard does not exist at all.
 */

/**
 * Fallback password when nothing is configured, so a fresh deploy is usable immediately.
 *
 * It is published in this file, so it protects nothing against anyone who can read the
 * repo. `usingDefaultPassword()` exists so the UI can say so out loud instead of letting it
 * quietly become the permanent setting.
 */
export const DEFAULT_PASSWORD = "demo-123";

export const TOKEN_COOKIE = "shiori_dash";
export const SESSION_COOKIE = "shiori_dash_session";

/**
 * Site-wide, not `/dashboard`.
 *
 * Scoping these to `/dashboard` meant the browser never sent them to
 * `/api/google-calendar/start`, whose auth gate then answered a bare "Not found" — the
 * dashboard worked, the Connect button did not. Any route that checks these cookies must be
 * inside this path.
 */
export const COOKIE_PATH = "/";
const SESSION_TTL_SECONDS = 60 * 60 * 12;

/**
 * The argon2id PHC string is stored base64-encoded as DASHBOARD_PASSWORD_HASH_B64.
 *
 * Not decoration: Next's env loader performs `$VAR` expansion, which silently eats
 * `$argon2id$v=19$m=…` and leaves a mangled 54-char string. Quoting does not help — only
 * backslash-escaping or base64 survive, and escaping would then be read back wrong by
 * `node --env-file`, so the app and the scripts would disagree. Base64 has no `$` at all.
 */
function storedHash(): string | null {
  const encoded = process.env.DASHBOARD_PASSWORD_HASH_B64;
  if (!encoded) return null;
  try {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    return decoded.startsWith("$argon2") ? decoded : null;
  } catch {
    return null;
  }
}

/** Always true: there is a built-in default, so the password box is always usable. */
export function passwordConfigured(): boolean {
  return true;
}

/** True while the built-in default is in force, i.e. no hash has been configured. */
export function usingDefaultPassword(): boolean {
  return storedHash() === null;
}

export function tokenConfigured(): boolean {
  return Boolean(process.env.DASHBOARD_TOKEN);
}

/**
 * There is always a password (the default at minimum), so the route always exists. Kept as
 * a function because the *intent* — never serve the dashboard with no gate at all — is
 * still what callers are asserting.
 */
export function dashboardConfigured(): boolean {
  return passwordConfigured() || tokenConfigured();
}

function sessionSecret(): string {
  const secret = process.env.DASHBOARD_SESSION_SECRET;
  if (!secret) throw new Error("DASHBOARD_SESSION_SECRET is required for password login.");
  return secret;
}

// ── password ────────────────────────────────────────────────────────────────

type Phc = {
  memory: number;
  passes: number;
  parallelism: number;
  salt: Buffer;
  tag: Buffer;
};

/** Parse `$argon2id$v=19$m=65536,t=3,p=1$<salt>$<tag>` (unpadded base64). */
function parsePhc(value: string): Phc | null {
  const parts = value.split("$");
  if (parts.length !== 6 || parts[1] !== "argon2id") return null;

  const params = new Map(
    parts[3].split(",").map((pair) => {
      const [key, raw] = pair.split("=");
      return [key, Number(raw)] as const;
    }),
  );
  const memory = params.get("m");
  const passes = params.get("t");
  const parallelism = params.get("p");
  if (!memory || !passes || !parallelism) return null;

  return {
    memory,
    passes,
    parallelism,
    salt: Buffer.from(parts[4], "base64"),
    tag: Buffer.from(parts[5], "base64"),
  };
}

export function verifyPassword(password: string): boolean {
  const stored = storedHash();

  // No configured hash: compare against the built-in default. Deliberately not hashed —
  // the value is public in this file, so argon2 would only add cost, not secrecy.
  if (!stored) {
    const a = Buffer.from(password);
    const b = Buffer.from(DEFAULT_PASSWORD);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  const phc = parsePhc(stored);
  if (!phc) {
    console.error("[dashboard] DASHBOARD_PASSWORD_HASH_B64 does not decode to an argon2id PHC string.");
    return false;
  }

  try {
    const computed = argon2Sync("argon2id", {
      message: password,
      nonce: phc.salt,
      parallelism: phc.parallelism,
      tagLength: phc.tag.length,
      memory: phc.memory,
      passes: phc.passes,
    });
    const candidate = Buffer.from(computed);
    return candidate.length === phc.tag.length && timingSafeEqual(candidate, phc.tag);
  } catch (error) {
    console.error("[dashboard] password verification failed:", error);
    return false;
  }
}

// ── session cookie ──────────────────────────────────────────────────────────

function sign(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

export function issueSession(): { value: string; maxAge: number } {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const nonce = randomBytes(8).toString("base64url");
  const payload = `${expires}.${nonce}`;
  return { value: `${payload}.${sign(payload)}`, maxAge: SESSION_TTL_SECONDS };
}

export function sessionValid(cookie: string | undefined): boolean {
  if (!cookie) return false;
  const index = cookie.lastIndexOf(".");
  if (index < 1) return false;

  const payload = cookie.slice(0, index);
  const provided = Buffer.from(cookie.slice(index + 1));
  const expected = Buffer.from(sign(payload));
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return false;

  const expires = Number(payload.split(".")[0]);
  return Number.isFinite(expires) && expires > Math.floor(Date.now() / 1000);
}

export function tokenValid(cookie: string | undefined): boolean {
  const expected = process.env.DASHBOARD_TOKEN;
  if (!expected || !cookie) return false;
  const a = Buffer.from(cookie);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ── brute-force damping ─────────────────────────────────────────────────────

const attempts = new Map<string, { count: number; first: number }>();
const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 10;

/** Returns false when the caller has burned through its attempts for now. */
export function registerAttempt(key: string): boolean {
  const now = Date.now();
  const entry = attempts.get(key);

  if (!entry || now - entry.first > WINDOW_MS) {
    attempts.set(key, { count: 1, first: now });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_ATTEMPTS;
}

export function clearAttempts(key: string): void {
  attempts.delete(key);
}
