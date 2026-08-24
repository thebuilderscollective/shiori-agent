import { query, queryOne } from "@/lib/db/client";
import { open, seal } from "@/lib/google/crypto";
import { refreshAccessToken } from "@/lib/google/oauth";

export type ConnectionStatus =
  | { state: "absent" }
  | { state: "revoked"; email: string; reason: string | null; connectedAt: Date }
  | { state: "connected"; email: string; connectedAt: Date; lastRefreshedAt: Date | null };

type Row = {
  google_email: string;
  ciphertext: Buffer;
  iv: Buffer;
  auth_tag: Buffer;
  key_version: number;
  connected_at: Date;
  last_refreshed_at: Date | null;
  revoked_at: Date | null;
  revoked_reason: string | null;
};

export async function saveCredentials(input: {
  ownerId: string;
  email: string;
  refreshToken: string;
  scopes: string[];
}): Promise<void> {
  const sealed = seal(input.refreshToken);
  await query(
    `insert into google_credentials
       (owner_id, google_email, ciphertext, iv, auth_tag, key_version, scopes,
        connected_at, last_refreshed_at, revoked_at, revoked_reason)
     values ($1, $2, $3, $4, $5, $6, $7, now(), null, null, null)
     on conflict (owner_id) do update set
       google_email = excluded.google_email,
       ciphertext = excluded.ciphertext,
       iv = excluded.iv,
       auth_tag = excluded.auth_tag,
       key_version = excluded.key_version,
       scopes = excluded.scopes,
       connected_at = now(),
       last_refreshed_at = null,
       revoked_at = null,
       revoked_reason = null`,
    [
      input.ownerId,
      input.email,
      sealed.ciphertext,
      sealed.iv,
      sealed.authTag,
      sealed.keyVersion,
      input.scopes,
    ],
  );
}

export async function connectionStatus(ownerId: string): Promise<ConnectionStatus> {
  const row = await queryOne<Row>(
    `select * from google_credentials where owner_id = $1`,
    [ownerId],
  );
  if (!row) return { state: "absent" };
  if (row.revoked_at) {
    return {
      state: "revoked",
      email: row.google_email,
      reason: row.revoked_reason,
      connectedAt: row.connected_at,
    };
  }
  return {
    state: "connected",
    email: row.google_email,
    connectedAt: row.connected_at,
    lastRefreshedAt: row.last_refreshed_at,
  };
}

export async function markRevoked(ownerId: string, reason: string): Promise<void> {
  await query(
    `update google_credentials set revoked_at = now(), revoked_reason = $2 where owner_id = $1`,
    [ownerId, reason.slice(0, 500)],
  );
}

export async function disconnect(ownerId: string): Promise<void> {
  await query(`delete from google_credentials where owner_id = $1`, [ownerId]);
}

/**
 * Access tokens last an hour, so they are minted on demand and cached in memory only.
 * Persisting them would add a second secret to protect for no benefit.
 */
type CachedToken = { token: string; expiresAt: number };
const cache = new Map<string, CachedToken>();

export async function accessTokenFor(ownerId: string): Promise<string | null> {
  const cached = cache.get(ownerId);
  // 60s of headroom so a token cannot expire mid-request.
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const row = await queryOne<Row>(
    `select * from google_credentials where owner_id = $1 and revoked_at is null`,
    [ownerId],
  );
  if (!row) return null;

  let refreshToken: string;
  try {
    refreshToken = open({
      ciphertext: row.ciphertext,
      iv: row.iv,
      authTag: row.auth_tag,
      keyVersion: row.key_version,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("[google] could not decrypt the stored refresh token:", reason);
    await markRevoked(ownerId, `decryption failed: ${reason}`);
    return null;
  }

  const outcome = await refreshAccessToken(refreshToken);
  if (!outcome.ok) {
    console.error(`[google] refresh failed (revoked=${outcome.revoked}): ${outcome.reason}`);
    if (outcome.revoked) await markRevoked(ownerId, outcome.reason);
    return null;
  }

  cache.set(ownerId, {
    token: outcome.accessToken,
    expiresAt: Date.now() + outcome.expiresInSeconds * 1000,
  });
  await query(
    `update google_credentials set last_refreshed_at = now() where owner_id = $1`,
    [ownerId],
  );
  return outcome.accessToken;
}

export function forgetCachedToken(ownerId: string): void {
  cache.delete(ownerId);
}
