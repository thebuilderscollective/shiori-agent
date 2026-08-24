-- shiori-simplified: commitment agent, initial schema.
-- Everything is reached server-side with the secret key, so RLS is enabled with no
-- policies: nothing is readable through the anon/publishable key.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- owners

create table owners (
  id               uuid primary key default gen_random_uuid(),
  telegram_user_id bigint      not null unique,
  display_name     text,
  timezone         text        not null default 'Asia/Singapore',
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------- commitments

create type commitment_status as enum ('active', 'paused', 'done', 'dropped');

create table commitments (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null references owners(id) on delete cascade,
  title             text not null,
  why               text,
  status            commitment_status not null default 'active',
  due_at            timestamptz,
  estimated_minutes int,
  next_step         text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index commitments_owner_status_idx on commitments (owner_id, status);
create index commitments_due_idx on commitments (owner_id, due_at) where due_at is not null;

-- Append-only history. Never updated, never deleted.
create table commitment_events (
  id            bigserial primary key,
  commitment_id uuid not null references commitments(id) on delete cascade,
  at            timestamptz not null default now(),
  actor         text not null check (actor in ('user', 'agent')),
  kind          text not null,
  payload       jsonb not null default '{}'::jsonb,
  note          text
);

create index commitment_events_commitment_idx on commitment_events (commitment_id, at desc);

-- ---------------------------------------------------------------- conversation

create table sessions (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references owners(id) on delete cascade,
  chat_id    text not null unique,
  created_at timestamptz not null default now()
);

-- Stores AgentInputItem JSON verbatim. Do not normalise: reasoning and function-call
-- items must round-trip exactly or the model rejects the replay.
create table session_items (
  id         bigserial primary key,
  session_id uuid not null references sessions(id) on delete cascade,
  item       jsonb not null,
  created_at timestamptz not null default now()
);

create index session_items_session_idx on session_items (session_id, id);

-- ---------------------------------------------------------------- transport

-- Telegram re-delivers an update until it gets a 2xx. Primary key + ON CONFLICT DO
-- NOTHING is the dedupe: if the insert reports no row, we have seen this update already.
create table telegram_updates (
  update_id   bigint primary key,
  received_at timestamptz not null default now()
);

create table runs (
  id          uuid primary key default gen_random_uuid(),
  chat_id     text not null,
  status      text not null check (status in ('running', 'done', 'failed')),
  input       text not null,
  reply       text,
  trace_id    text,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  error       text
);

create index runs_chat_idx on runs (chat_id, started_at desc);

-- ---------------------------------------------------------------- lock down

alter table owners            enable row level security;
alter table commitments       enable row level security;
alter table commitment_events enable row level security;
alter table sessions          enable row level security;
alter table session_items     enable row level security;
alter table telegram_updates  enable row level security;
alter table runs              enable row level security;
