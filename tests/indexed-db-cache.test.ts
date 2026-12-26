import * as assert from "remix/assert"
import { describe, it } from "remix/test"
import { createConsoleCache, CONSOLE_CACHE_PATHS } from "../app/ui/console/cache.ts"
import type { SnapshotPersistence } from "../app/ui/console/indexed-db.ts"

const path = CONSOLE_CACHE_PATHS[0]
const saved = JSON.stringify({ [path]: { at: 100, data: { sessions: [] } } })
function delayed() {
  let resolve!: (value: unknown) => void
  const pending = new Promise<unknown>(done => { resolve = done })
  const writes: string[] = []
  const persistence: SnapshotPersistence = {
    read: () => pending,
    replace: async (_scope, value) => { writes.push(value) },
    clear: async () => { writes.length = 0 },
    flush: async () => {},
  }
  return { persistence, resolve, writes }
}

describe("asynchronous Console hydration", () => {
  it("does not revive data after sign-out", async () => {
    const disk = delayed()
    const cache = createConsoleCache(undefined, () => 101, disk.persistence)
    cache.select("alice:login")
    cache.clear()
    disk.resolve(saved)
    await cache.flush()
    assert.equal(cache.read(path), undefined)
    assert.equal(disk.writes.length, 0)
  })
  it("does not restore data invalidated by an in-flight mutation", async () => {
    const disk = delayed()
    const cache = createConsoleCache(undefined, () => 101, disk.persistence)
    cache.select("alice:login")
    cache.invalidate()
    disk.resolve(saved)
    await cache.flush()
    assert.equal(cache.read(path), undefined)
  })
  it("does not overwrite a newer server response with a disk snapshot", async () => {
    const disk = delayed()
    const cache = createConsoleCache(undefined, () => 101, disk.persistence)
    cache.select("alice:login")
    const fresh = { sessions: [{ id: "new", prompt: "Fresh", status: "completed", kind: "chat", ts: 2 }] }
    cache.write(path, fresh)
    disk.resolve(saved)
    await cache.flush()
    assert.equal(JSON.stringify(cache.read(path)), JSON.stringify(fresh))
  })
  it("never persists an artifact gallery", async () => {
    const disk = delayed()
    const cache = createConsoleCache(undefined, () => 101, disk.persistence)
    cache.select("alice:login")
    disk.resolve(saved)
    await cache.ready()
    cache.write(CONSOLE_CACHE_PATHS[4], { artifacts: [], nextCursor: null })
    await cache.flush()
    assert.equal(disk.writes.some(value => value.includes("artifacts")), false)
  })
})
