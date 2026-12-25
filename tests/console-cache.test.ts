import * as assert from "remix/assert"
import { describe, it } from "remix/test"
import { createConsoleCache, consoleCacheScope, CONSOLE_CACHE_PATHS, CONSOLE_CACHE_TTL_MS, validConsoleSnapshot, type CacheStorage } from "../app/ui/console/cache.ts"

const path = CONSOLE_CACHE_PATHS[0]
const data = { sessions: [{ id: "chat_1", prompt: "A private session", status: "completed", kind: "chat", ts: 1 }] }
function memoryStorage(): CacheStorage {
  const values = new Map<string, string>()
  return {
    get length() { return values.size },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: (key) => { values.delete(key) },
  }
}

describe("Console list snapshots", () => {
  it("requires both account and login-session identities", () => {
    assert.equal(consoleCacheScope("a", "s"), "a:s")
    assert.equal(consoleCacheScope("a", undefined), "")
    const cache = createConsoleCache(memoryStorage())
    cache.write(path, data)
    assert.equal(cache.read(path), undefined)
  })
  it("reuses provisioned lists across page instances", () => {
    const storage = memoryStorage()
    const provision = createConsoleCache(storage, () => 100)
    provision.select("a:login")
    provision.write(path, data)
    const console = createConsoleCache(storage, () => 101)
    console.select("a:login")
    assert.equal(JSON.stringify(console.read(path)), JSON.stringify(data))
  })
  it("expires snapshots and rejects future timestamps", () => {
    let now = 100
    const storage = memoryStorage()
    const cache = createConsoleCache(storage, () => now)
    cache.select("a:s")
    cache.write(path, data)
    now += CONSOLE_CACHE_TTL_MS
    assert.equal(cache.read(path), undefined)
    cache.write(path, data)
    const earlier = createConsoleCache(storage, () => 1)
    earlier.select("a:s")
    assert.equal(earlier.read(path), undefined)
  })
  it("does not reuse another account or another login's data", () => {
    const storage = memoryStorage()
    const cache = createConsoleCache(storage)
    cache.select("a:first")
    cache.write(path, data)
    cache.select("b:second")
    assert.equal(cache.read(path), undefined)
    cache.select("a:second")
    assert.equal(cache.read(path), undefined)
    cache.select("a:first")
    assert.equal(cache.read(path), undefined)
  })
  it("discards reads that finish after a mutation invalidates the cache", () => {
    const cache = createConsoleCache(memoryStorage())
    cache.select("a:s")
    const stamp = cache.ticket()
    cache.invalidate()
    cache.write(path, data, stamp)
    assert.equal(cache.current(stamp), false)
    assert.equal(cache.read(path), undefined)
    cache.write(path, data)
    assert.equal(JSON.stringify(cache.read(path)), JSON.stringify(data))
  })
  it("does not let an old account's request repopulate a new scope", () => {
    const cache = createConsoleCache(memoryStorage())
    cache.select("a:s")
    const stamp = cache.ticket()
    cache.select("b:s")
    cache.write(path, data, stamp)
    assert.equal(cache.read(path), undefined)
  })
  it("clears persisted data and invalidates in-flight work on sign-out", () => {
    const storage = memoryStorage()
    const cache = createConsoleCache(storage)
    cache.select("a:s")
    cache.write(path, data)
    const stamp = cache.ticket()
    cache.clear()
    cache.write(path, data, stamp)
    assert.equal(cache.read(path), undefined)
    const next = createConsoleCache(storage)
    next.select("a:s")
    assert.equal(next.read(path), undefined)
  })
  it("treats unavailable storage as a non-fatal memory-only cache", () => {
    const fail = () => { throw new Error("Storage blocked") }
    const storage: CacheStorage = { get length(): number { throw new Error("blocked") }, key: fail, getItem: fail, setItem: fail, removeItem: fail }
    const cache = createConsoleCache(storage)
    cache.select("a:s")
    cache.write(path, data)
    assert.equal(JSON.stringify(cache.read(path)), JSON.stringify(data))
    cache.clear()
  })
  it("keeps identity stable across mutations but rejects a previous login lifetime", () => {
    const cache = createConsoleCache(memoryStorage())
    cache.select("a:s")
    const stamp = cache.ticket()
    cache.invalidate()
    assert.equal(cache.sameIdentity(stamp), true)
    assert.equal(cache.current(stamp), false)
    cache.clear()
    cache.select("a:s")
    assert.equal(cache.sameIdentity(stamp), false)
  })
  it("ignores corrupted storage", () => {
    const storage = memoryStorage()
    const cache = createConsoleCache(storage)
    cache.select("a:s")
    cache.write(path, data)
    storage.setItem(storage.key(0)!, "not json")
    const next = createConsoleCache(storage)
    next.select("a:s")
    assert.equal(next.read(path), undefined)
  })
  it("does not persist credits, chat contents, unknown endpoints or malformed lists", () => {
    const cache = createConsoleCache(memoryStorage())
    cache.select("a:s")
    for (const endpoint of ["/api/controller/credits", "/api/controller/chats?id=chat_1", "/other"]) {
      cache.write(endpoint, data)
      assert.equal(cache.read(endpoint), undefined)
    }
    cache.write(path, { sessions: [{ id: "missing-fields" }] })
    assert.equal(cache.read(path), undefined)
    assert.equal(validConsoleSnapshot(CONSOLE_CACHE_PATHS[1], { schedules: [] }), true)
    assert.equal(validConsoleSnapshot(CONSOLE_CACHE_PATHS[2], { enabled: true, items: [] }), true)
    assert.equal(validConsoleSnapshot(CONSOLE_CACHE_PATHS[3], { connected: false, configured: true }), true)
  })
})
