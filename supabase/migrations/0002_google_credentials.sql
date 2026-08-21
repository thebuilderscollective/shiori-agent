-- Google Calendar connection for the owner.
--
-- The refresh token is the long-lived secret, so it is stored encrypted with AES-256-GCM
-- rather than in plaintext: a database dump on its own does not grant calendar access.
-- `key_version` exists so GOOGLE_TOKEN_ENCRYPTION_KEY can be rotated without guessing
-- which key a row was written with.

create table google_credentials (
  owner_id          uuid primary key references owners(id) on delete cascade,
  google_email      text not null,
  ciphertext        bytea not null,
  iv                bytea not null,
  auth_tag          bytea not null,
  key_version       int  not null,
  scopes            text[] not null default '{}',
  connected_at      timestamptz not null default now(),
  last_refreshed_at timestamptz,
  -- Set when Google rejects the refresh token, so the UI can ask for a reconnect
  -- instead of failing silently on every turn.
  revoked_at        timestamptz,
  revoked_reason    text
);

alter table google_credentials enable row level security;
