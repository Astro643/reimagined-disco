import { sql } from "remix/data-table"

import { goalKv } from "../data/tables.ts"
import { db, select } from "./db.ts"

// Postgres-backed key/value store: box ids, web-search tab ids, and other
// small per-run values with optional TTL.

export async function kvGet<T = unknown>(key: string): Promise<T | null> {
  const rows = await select<{ value: T }>(sql`
    SELECT value FROM goal_kv
    WHERE key = ${key} AND (expires_at IS NULL OR expires_at > now())
  `)
  return rows[0]?.value ?? null
}

export async function kvSet(key: string, value: unknown, opts?: { ex?: number }) {
  const expiresAt = opts?.ex ? new Date(Date.now() + opts.ex * 1000) : null
  await db.exec(sql`
    INSERT INTO goal_kv (key, value, expires_at, updated_at)
    VALUES (${key}, ${JSON.stringify(value)}::jsonb, ${expiresAt}, now())
    ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = now()
  `)
}

// Atomically increments a numeric counter, refusing once it would reach `limit`.
// Returns true when the increment was allowed. expiresAt keeps goal_kv from accumulating dead rows.
export async function kvTryIncrement(key: string, limit: number, exSeconds: number): Promise<boolean> {
  const rows = await select<{ n: number }>(sql`
    INSERT INTO goal_kv (key, value, expires_at, updated_at)
    VALUES (${key}, '1'::jsonb, now() + make_interval(secs => ${exSeconds}), now())
    ON CONFLICT (key) DO UPDATE
      SET value = ((goal_kv.value #>> '{}')::int + 1)::jsonb,
          expires_at = now() + make_interval(secs => ${exSeconds}),
          updated_at = now()
      WHERE (goal_kv.value #>> '{}')::int < ${limit}
    RETURNING (goal_kv.value #>> '{}')::int AS n
  `)
  return rows.length > 0
}

export async function kvDel(key: string) {
  await db.deleteMany(goalKv, { where: { key } })
}

export async function ping() {
  await db.exec(sql`SELECT 1`)
}
