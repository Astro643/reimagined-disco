import { STORAGE_CHOICE_KEY } from "./shared.ts"
import { createIndexedDbPersistence, type SnapshotPersistence } from "./indexed-db.ts"

// Display data only, shown at once while a fresh copy loads. Never use these snapshots for authorization or billing.
export const CONSOLE_CACHE_PATHS = [
  "/api/controller/sessions",
  "/api/controller/schedules",
  "/api/controller/connectors",
  "/api/controller/discord",
  "/api/controller/artifacts?q=&order=newest",
] as const
const PREFIX = "controller_console_cache_v1:"
export const CONSOLE_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_BYTES = 512_000

export interface CacheStorage {
  readonly length: number
  key(index: number): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}
export interface CacheTicket { scope: string; generation: number; identity: number }
interface Entry { at: number; data: unknown }
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value)
const strings = (value: Record<string, unknown>, keys: string[]) => keys.every((key) => typeof value[key] === "string")
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value)

export function validConsoleSnapshot(path: string, data: unknown): boolean {
  if (!object(data)) return false
  if (path === CONSOLE_CACHE_PATHS[0]) return Array.isArray(data.sessions) && data.sessions.length <= 100 && data.sessions.every((item) => object(item) && strings(item, ["id", "prompt", "status", "kind"]) && finite(item.ts) && (item.title === undefined || typeof item.title === "string"))
  if (path === CONSOLE_CACHE_PATHS[1]) return Array.isArray(data.schedules) && data.schedules.length <= 100 && data.schedules.every((item) => object(item) && strings(item, ["id", "prompt", "kind", "run_at", "tz", "next_run_at"]) && (item.weekday === null || finite(item.weekday)))
  if (path === CONSOLE_CACHE_PATHS[2]) return typeof data.enabled === "boolean" && Array.isArray(data.items) && data.items.length <= 2000 && data.items.every((item) => object(item) && strings(item, ["slug", "name"]) && ["connected", "common", "noAuth", "available"].every((key) => typeof item[key] === "boolean"))
  if (path === CONSOLE_CACHE_PATHS[3]) return typeof data.connected === "boolean" && (data.configured === undefined || typeof data.configured === "boolean") && (data.guild == null || (object(data.guild) && strings(data.guild, ["id", "name"])))
  if (path === CONSOLE_CACHE_PATHS[4]) return (data.nextCursor === null || typeof data.nextCursor === "string") && Array.isArray(data.artifacts) && data.artifacts.length <= 100 && data.artifacts.every((item) => object(item) && strings(item, ["id", "name", "runId"]) && finite(item.size) && finite(item.ts))
  return false
}

/** Scope contains an account ID and a non-secret login-session ID, never a session token. */
export function consoleCacheScope(userId: unknown, sessionId: unknown): string {
  return typeof userId === "string" && userId && typeof sessionId === "string" && sessionId ? `${userId}:${sessionId}` : ""
}

export function createConsoleCache(storage?: CacheStorage, now: () => number = Date.now, persistence: SnapshotPersistence | undefined = storage ? undefined : createIndexedDbPersistence(), allowDisk: () => boolean = () => true) {
  let hydration: Promise<void> = Promise.resolve()
  let scope = ""
  let generation = 0
  let identity = 0
  let entries: Record<string, Entry> = {}
  const key = () => PREFIX + encodeURIComponent(scope)
  const disk = () => {
    if (storage) return storage
    try { return typeof window === "undefined" ? undefined : window.sessionStorage } catch { return undefined }
  }
  const removeOtherScopes = (keep = "") => {
    try {
      const s = disk()
      if (!s) return
      for (let i = s.length - 1; i >= 0; i--) {
        const name = s.key(i)
        if (name?.startsWith(PREFIX) && name !== keep) s.removeItem(name)
      }
    } catch {}
  }
  const persist = () => {
    if (!scope) return
    if (!allowDisk()) {
      // Essential only: keep snapshots in memory and leave nothing on the device.
      try { void persistence?.clear(); disk()?.removeItem(key()) } catch {}
      return
    }
    try {
      // Artifacts are memory-only; search, chats, credentials and billing are never accepted.
      const safe = Object.fromEntries(Object.entries(entries).filter(([path]) => path !== CONSOLE_CACHE_PATHS[4]))
      const value = JSON.stringify(safe)
      if (value.length <= MAX_BYTES) void persistence?.replace(scope, value)
      else void persistence?.clear()
      if (value.length <= MAX_BYTES) disk()?.setItem(key(), value)
      else disk()?.removeItem(key())
    } catch {}
  }
  const ticket = (): CacheTicket => ({ scope, generation, identity })
  const sameIdentity = (stamp: CacheTicket) => stamp.scope === scope && stamp.identity === identity
  const current = (stamp: CacheTicket) => sameIdentity(stamp) && stamp.generation === generation
  const select = (next: string) => {
    if (scope === next) return
    generation++
    identity++
    scope = next
    entries = {}
    removeOtherScopes(scope ? key() : "")
    if (!scope) { void persistence?.clear(); return }
    const stamp = ticket()
    hydration = (async () => {
      const raw = await persistence?.read(scope)
      if (!current(stamp)) return
      try {
        const saved: unknown = typeof raw === "string" && raw.length <= MAX_BYTES ? JSON.parse(raw) : null
        if (object(saved)) for (const path of CONSOLE_CACHE_PATHS.slice(0, 4)) {
          const item = saved[path]
          if (!entries[path] && object(item) && finite(item.at) && now() >= Number(item.at) && now() - Number(item.at) < CONSOLE_CACHE_TTL_MS && validConsoleSnapshot(path, item.data)) entries[path] = { at: Number(item.at), data: item.data }
        }
      } catch {}
      persist()
    })().catch(() => undefined)
    try {
      const saved: unknown = JSON.parse(disk()?.getItem(key()) ?? "null")
      if (!object(saved)) return
      for (const path of CONSOLE_CACHE_PATHS.slice(0, 4)) {
        const item = saved[path]
        if (object(item) && finite(item.at) && now() >= Number(item.at) && now() - Number(item.at) < CONSOLE_CACHE_TTL_MS && validConsoleSnapshot(path, item.data)) entries[path] = { at: Number(item.at), data: item.data }
      }
    } catch {}
  }
  const read = <T>(path: string): T | undefined => {
    const item = scope ? entries[path] : undefined
    if (!item) return undefined
    if (now() < item.at || now() - item.at >= CONSOLE_CACHE_TTL_MS) {
      delete entries[path]
      persist()
      return undefined
    }
    return item.data as T
  }
  const write = (path: string, data: unknown, stamp = ticket()) => {
    if (!scope || !current(stamp) || !validConsoleSnapshot(path, data)) return
    entries[path] = { at: now(), data }
    persist()
  }
  const invalidate = () => {
    generation++
    entries = {}
    void persistence?.clear()
    try { if (scope) disk()?.removeItem(key()) } catch {}
  }
  const clear = () => { identity++; invalidate(); scope = ""; removeOtherScopes() }
  const ready = () => hydration
  const flush = async () => { await hydration; await persistence?.flush() }
  return { select, ready, flush, read, write, ticket, current, sameIdentity, invalidate, clear }
}

export const consoleCache = createConsoleCache(undefined, Date.now, createIndexedDbPersistence(), () => {
  try { return localStorage.getItem(STORAGE_CHOICE_KEY)?.endsWith(":all") === true } catch { return false }
})
