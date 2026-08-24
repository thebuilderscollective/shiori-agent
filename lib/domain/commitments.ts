import { query, queryOne, withTransaction } from "@/lib/db/client";

export type CommitmentStatus = "active" | "paused" | "done" | "dropped";

export type Commitment = {
  id: string;
  owner_id: string;
  title: string;
  why: string | null;
  status: CommitmentStatus;
  due_at: Date | null;
  estimated_minutes: number | null;
  next_step: string | null
  created_at: Date;
  updated_at: Date;
};

export type CommitmentEvent = {
  id: string;
  commitment_id: string;
  at: Date;
  actor: "user" | "agent";
  kind: string;
  payload: Record<string, unknown>;
  note: string | null;
};

export async function ensureOwner(
  telegramUserId: number,
  timezone: string,
  displayName?: string,
): Promise<{ id: string; timezone: string }> {
  const row = await queryOne<{ id: string; timezone: string }>(
    `insert into owners (telegram_user_id, timezone, display_name)
     values ($1, $2, $3)
     on conflict (telegram_user_id) do update
       set display_name = coalesce(excluded.display_name, owners.display_name)
     returning id, timezone`,
    [telegramUserId, timezone, displayName ?? null],
  );
  if (!row) {
    throw new Error("Failed to resolve owner.");
  }
  return row;
}

export async function listCommitments(
  ownerId: string,
  filters: {
    status?: CommitmentStatus | null;
    dueBefore?: Date | null;
    search?: string | null;
  } = {},
): Promise<Commitment[]> {
  return query<Commitment>(
    `select * from commitments
     where owner_id = $1
       and ($2::commitment_status is null or status = $2::commitment_status)
       and ($3::timestamptz is null or (due_at is not null and due_at <= $3::timestamptz))
       and ($4::text is null or title ilike '%' || $4 || '%' or coalesce(why, '') ilike '%' || $4 || '%')
     order by
       status <> 'active',
       due_at nulls last,
       created_at`,
    [ownerId, filters.status ?? null, filters.dueBefore ?? null, filters.search ?? null],
  );
}

export async function getCommitment(
  ownerId: string,
  id: string,
): Promise<{ commitment: Commitment; events: CommitmentEvent[] } | null> {
  const commitment = await queryOne<Commitment>(
    `select * from commitments where owner_id = $1 and id = $2`,
    [ownerId, id],
  );
  if (!commitment) return null;

  const events = await query<CommitmentEvent>(
    `select * from commitment_events where commitment_id = $1 order by at desc limit 5`,
    [id],
  );
  return { commitment, events };
}

export async function createCommitment(
  ownerId: string,
  input: {
    title: string;
    why?: string | null;
    dueAt?: Date | null;
    estimatedMinutes?: number | null;
    nextStep?: string | null;
  },
): Promise<Commitment> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<Commitment>(
      `insert into commitments (owner_id, title, why, due_at, estimated_minutes, next_step)
       values ($1, $2, $3, $4, $5, $6)
       returning *`,
      [
        ownerId,
        input.title,
        input.why ?? null,
        input.dueAt ?? null,
        input.estimatedMinutes ?? null,
        input.nextStep ?? null,
      ],
    );
    const created = rows[0];
    await client.query(
      `insert into commitment_events (commitment_id, actor, kind, payload)
       values ($1, 'agent', 'created', $2)`,
      [created.id, JSON.stringify(input)],
    );
    return created;
  });
}

const PATCHABLE = {
  title: "title",
  why: "why",
  status: "status",
  dueAt: "due_at",
  estimatedMinutes: "estimated_minutes",
  nextStep: "next_step",
} as const;

export type CommitmentPatch = Partial<{
  title: string;
  why: string | null;
  status: CommitmentStatus;
  dueAt: Date | null;
  estimatedMinutes: number | null;
  nextStep: string | null;
}>;

export async function updateCommitment(
  ownerId: string,
  id: string,
  patch: CommitmentPatch,
  note?: string | null,
): Promise<{ commitment: Commitment; changed: string[] } | null> {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined) as [
    keyof typeof PATCHABLE,
    unknown,
  ][];
  if (entries.length === 0) return null;

  return withTransaction(async (client) => {
    const before = await client.query<Commitment>(
      `select * from commitments where owner_id = $1 and id = $2 for update`,
      [ownerId, id],
    );
    if (before.rowCount === 0) return null;

    const assignments = entries.map(
      ([key], index) =>
        `${PATCHABLE[key]} = $${index + 3}${PATCHABLE[key] === "status" ? "::commitment_status" : ""}`,
    );
    const { rows } = await client.query<Commitment>(
      `update commitments set ${assignments.join(", ")}, updated_at = now()
       where owner_id = $1 and id = $2
       returning *`,
      [ownerId, id, ...entries.map(([, value]) => value)],
    );

    const updated = rows[0];
    const changed = entries.map(([key]) => PATCHABLE[key]);
    const kind = patch.status !== undefined
      ? "status_changed"
      : patch.dueAt !== undefined
        ? "rescheduled"
        : "updated";

    await client.query(
      `insert into commitment_events (commitment_id, actor, kind, payload, note)
       values ($1, 'agent', $2, $3, $4)`,
      [id, kind, JSON.stringify({ changed, patch }), note ?? null],
    );
    return { commitment: updated, changed };
  });
}

export async function addNote(
  ownerId: string,
  id: string,
  note: string,
): Promise<boolean> {
  const owned = await queryOne<{ id: string }>(
    `select id from commitments where owner_id = $1 and id = $2`,
    [ownerId, id],
  );
  if (!owned) return false;

  await query(
    `insert into commitment_events (commitment_id, actor, kind, note)
     values ($1, 'user', 'noted', $2)`,
    [id, note],
  );
  return true;
}
