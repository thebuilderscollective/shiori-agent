-- Conversation sessions roll over instead of running forever.
--
-- Before this, `chat_id` was unique: one immortal session per Telegram chat. That forced a
-- replay cap, and the cap's tail-slice cut between a function_call and its result, which
-- wedged the bot permanently (OpenAI rejects a tool result whose call is missing).
--
-- Now a chat has many sessions. A new one starts when the previous is idle, full, or the
-- owner asks. History is never sliced, so a call and its result can no longer be separated.

alter table sessions drop constraint sessions_chat_id_key;

-- Per-chat counter, so Langfuse sessions read as "920904695:3" rather than a bare uuid.
alter table sessions add column seq int not null default 1;

-- Denormalised so the rollover decision is a single indexed row read per turn.
alter table sessions add column last_activity_at timestamptz not null default now();
alter table sessions add column item_count int not null default 0;

-- Set when the session is retired; a session with ended_at is never appended to again.
alter table sessions add column ended_at timestamptz;
alter table sessions add column ended_reason text;

-- Backfill the rows that already exist.
update sessions s set
  item_count = coalesce(counts.n, 0),
  last_activity_at = coalesce(counts.last_at, s.created_at)
from (
  select session_id, count(*)::int as n, max(created_at) as last_at
  from session_items group by session_id
) counts
where counts.session_id = s.id;

with ordered as (
  select id, row_number() over (partition by chat_id order by created_at) as rn
  from sessions
)
update sessions s set seq = ordered.rn from ordered where ordered.id = s.id;

-- Finding the current session for a chat is the hot path.
create index sessions_chat_current_idx on sessions (chat_id, created_at desc);

-- One live session per chat at a time; retired ones are exempt.
create unique index sessions_one_open_per_chat_idx on sessions (chat_id) where ended_at is null;
