// Minimal error log in goal_kv: the last few failures per person, shown under
// Settings → Recent errors so bugs surface without Render log access. Every write is
// best-effort — a failed log write must never mask the error it was recording.

import { kvGet, kvSet } from "./store.ts"

export interface ErrorEntry {
  ts: number
  // Where it happened, e.g. "run <id>" or "schedules sweep".
  context: string
  message: string
}

const MAX_ENTRIES = 20
const TTL_SECONDS = 30 * 24 * 60 * 60
const SYSTEM_KEY = "error_log:system"

const keyFor = (userId: string) => `error_log:${userId}`

export async function logError(userId: string | null, context: string, error: unknown) {
  const message = (error instanceof Error ? error.message : String(error ?? "")).slice(0, 500) || "unknown error"
  try {
    const key = userId ? keyFor(userId) : SYSTEM_KEY
    const prev = (await kvGet<ErrorEntry[]>(key)) ?? []
    const entry: ErrorEntry = { ts: Date.now(), context: context.slice(0, 120), message }
    await kvSet(key, [entry, ...prev].slice(0, MAX_ENTRIES), { ex: TTL_SECONDS })
  } catch {
    // Logging is observability, not a dependency of the failing path.
  }
}

export async function recentErrors(userId: string, includeSystem = false): Promise<ErrorEntry[]> {
  const own = (await kvGet<ErrorEntry[]>(keyFor(userId)).catch(() => null)) ?? []
  if (!includeSystem) return own
  const system = (await kvGet<ErrorEntry[]>(SYSTEM_KEY).catch(() => null)) ?? []
  return [...own, ...system]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_ENTRIES)
}
