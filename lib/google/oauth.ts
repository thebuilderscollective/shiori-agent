/**
 * Google OAuth, read-only. The scopes here are security policy, not configuration — they
 * are exactly what the consent screen is verified for, and nothing may write to a calendar.
 */
export const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events.readonly",
  "https://www.googleapis.com/auth/calendar.freebusy",
] as const;

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

export type TokenExchange = {
  refreshToken: string | null;
  accessToken: string;
  expiresInSeconds: number;
  scopes: string[];
  email: string | null;
};

function clientId(): string {
  const value = process.env.GOOGLE_OAUTH_CLIENT_ID;
  if (!value) throw new Error("GOOGLE_OAUTH_CLIENT_ID is required.");
  return value;
}

function clientSecret(): string {
  const value = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!value) throw new Error("GOOGLE_OAUTH_CLIENT_SECRET is required.");
  return value;
}

export function redirectUri(origin: string): string {
  return `${origin.replace(/\/$/, "")}/api/google-calendar/callback`;
}

export function authUrl(origin: string, state: string): string {
  const url = new URL(AUTH_ENDPOINT);
  url.searchParams.set("client_id", clientId());
  url.searchParams.set("redirect_uri", redirectUri(origin));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("state", state);
  // Required to get a refresh token at all, and `consent` forces one to be re-issued even
  // if this account has already granted access before.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  const owner = process.env.GOOGLE_OWNER_EMAIL;
  if (owner) url.searchParams.set("login_hint", owner);
  return url.toString();
}

/** Decode the `id_token` payload without verifying — the token came straight from
 *  Google's token endpoint over TLS, so it is only being read for the email claim. */
function emailFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) return null;
  const parts = idToken.split(".");
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      email?: string;
    };
    return payload.email ?? null;
  } catch {
    return null;
  }
}

export async function exchangeCode(code: string, origin: string): Promise<TokenExchange> {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId(),
      client_secret: clientSecret(),
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
  });

  const payload = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    id_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !payload.access_token) {
    throw new Error(
      `Google token exchange failed: ${payload.error_description ?? payload.error ?? response.status}`,
    );
  }

  return {
    refreshToken: payload.refresh_token ?? null,
    accessToken: payload.access_token,
    expiresInSeconds: payload.expires_in ?? 3600,
    scopes: payload.scope?.split(" ") ?? [],
    email: emailFromIdToken(payload.id_token),
  };
}

export type RefreshOutcome =
  | { ok: true; accessToken: string; expiresInSeconds: number }
  /** Google rejected the refresh token itself — the owner has to reconnect. */
  | { ok: false; revoked: boolean; reason: string };

export async function refreshAccessToken(refreshToken: string): Promise<RefreshOutcome> {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId(),
      client_secret: clientSecret(),
      grant_type: "refresh_token",
    }),
  });

  const payload = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (response.ok && payload.access_token) {
    return {
      ok: true,
      accessToken: payload.access_token,
      expiresInSeconds: payload.expires_in ?? 3600,
    };
  }

  // `invalid_grant` is the specific case where the grant is gone for good: revoked in the
  // Google account, password changed, or the token expired from disuse.
  const revoked = payload.error === "invalid_grant";
  return {
    ok: false,
    revoked,
    reason: payload.error_description ?? payload.error ?? `HTTP ${response.status}`,
  };
}
