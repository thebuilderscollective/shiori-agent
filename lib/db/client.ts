import { Pool, type PoolClient, type QueryResultRow } from "pg";

import { env } from "@/lib/env";

// Reuse the pool across hot reloads in dev; otherwise every edit leaks connections
// against the Supabase pooler, which has a much lower ceiling than a direct connection.
const globalForPool = globalThis as unknown as { shioriPool?: Pool };

function pool(): Pool {
  if (!globalForPool.shioriPool) {
    globalForPool.shioriPool = new Pool({
      connectionString: env.databaseUrl,
      // Supabase's pooler terminates TLS with its own chain.
      ssl: { rejectUnauthorized: false },
      max: 4,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalForPool.shioriPool;
}

export async function query<T extends QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  const result = await pool().query<T>(text, values);
  return result.rows;
}

export async function queryOne<T extends QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, values);
  return rows[0] ?? null;
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
