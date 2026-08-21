import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * AES-256-GCM for the Google refresh token, and an HMAC-signed OAuth `state`.
 *
 * The refresh token is the durable secret — it outlives access tokens and grants calendar
 * access indefinitely — so it never sits in the database in plaintext. `keyVersion` is
 * stored alongside so the key can be rotated later without guessing.
 */

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

export type Sealed = {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  keyVersion: number;
};

function encryptionKey(): Buffer {
  const encoded = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!encoded) throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY is required.");

  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) {
    throw new Error(
      `GOOGLE_TOKEN_ENCRYPTION_KEY must decode to 32 bytes for AES-256, got ${key.length}.`,
    );
  }
  return key;
}

export function keyVersion(): number {
  return Number(process.env.GOOGLE_TOKEN_KEY_VERSION ?? 1);
}

export function seal(plaintext: string): Sealed {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return { ciphertext, iv, authTag: cipher.getAuthTag(), keyVersion: keyVersion() };
}

export function open(sealed: Sealed): string {
  if (sealed.keyVersion !== keyVersion()) {
    throw new Error(
      `Stored token was sealed with key version ${sealed.keyVersion} but the configured key is version ${keyVersion()}.`,
    );
  }
  const decipher = createDecipheriv(ALGORITHM, encryptionKey(), sealed.iv);
  decipher.setAuthTag(sealed.authTag);
  return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]).toString("utf8");
}

// ── OAuth state ─────────────────────────────────────────────────────────────

/**
 * Signed rather than stored: a stateless `state` needs no table and no cleanup, and still
 * proves the callback belongs to a flow this server started (CSRF protection).
 */
function stateSecret(): string {
  const secret = process.env.DASHBOARD_SESSION_SECRET;
  if (!secret) throw new Error("DASHBOARD_SESSION_SECRET is required to sign the OAuth state.");
  return secret;
}

const STATE_TTL_SECONDS = 15 * 60;

export function issueState(): string {
  const payload = `${Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS}.${randomBytes(8).toString("base64url")}`;
  const signature = createHmac("sha256", stateSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function stateValid(state: string | null): boolean {
  if (!state) return false;
  const index = state.lastIndexOf(".");
  if (index < 1) return false;

  const payload = state.slice(0, index);
  const provided = Buffer.from(state.slice(index + 1));
  const expected = Buffer.from(
    createHmac("sha256", stateSecret()).update(payload).digest("base64url"),
  );
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return false;

  const expires = Number(payload.split(".")[0]);
  return Number.isFinite(expires) && expires > Math.floor(Date.now() / 1000);
}
