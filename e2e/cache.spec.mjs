import { test, expect } from "@playwright/test"

async function harness(page) {
  // Fail with the missing dependency URL instead of a generic dynamic-import error.
  for (const module of ["cache.ts", "indexed-db.ts", "shared.ts"]) {
    const response = await page.request.get("http://127.0.0.1:5174/" + module)
    expect(response.ok(), "cache harness must serve " + module).toBe(true)
    expect(response.headers()["content-type"]).toContain("text/javascript")
  }
  await page.goto("http://127.0.0.1:5174/")
}

test("provisioned summaries survive a reload through real IndexedDB, not session storage", async ({ page }) => {
  await harness(page)
  await page.evaluate(async () => {
    const { createConsoleCache, CONSOLE_CACHE_PATHS } = await import("/cache.ts")
    const cache = createConsoleCache()
    cache.select("alice:login")
    await cache.ready()
    cache.write(CONSOLE_CACHE_PATHS[0], { sessions: [{ id: "chat", prompt: "Recent request", kind: "chat", status: "completed", ts: 1 }] })
    cache.write(CONSOLE_CACHE_PATHS[4], { artifacts: [], nextCursor: null })
    await cache.flush()
    sessionStorage.clear()
  })
  await page.reload()
  const restored = await page.evaluate(async () => {
    const { createConsoleCache, CONSOLE_CACHE_PATHS } = await import("/cache.ts")
    const cache = createConsoleCache()
    cache.select("alice:login")
    await cache.ready()
    return { sessions: cache.read(CONSOLE_CACHE_PATHS[0]), artifacts: cache.read(CONSOLE_CACHE_PATHS[4]) ?? null }
  })
  expect(restored.sessions.sessions[0].id).toBe("chat")
  expect(restored.artifacts).toBeNull()
})

test("account switching and logout remove durable snapshots", async ({ page }) => {
  await harness(page)
  const result = await page.evaluate(async () => {
    const { createConsoleCache, CONSOLE_CACHE_PATHS } = await import("/cache.ts")
    const cache = createConsoleCache()
    cache.select("alice:login"); await cache.ready()
    cache.write(CONSOLE_CACHE_PATHS[0], { sessions: [] }); await cache.flush()
    cache.select("bob:login"); await cache.ready()
    const leaked = cache.read(CONSOLE_CACHE_PATHS[0]) ?? null
    cache.write(CONSOLE_CACHE_PATHS[0], { sessions: [] }); await cache.flush()
    cache.clear(); await cache.flush()
    sessionStorage.clear()
    const next = createConsoleCache()
    next.select("bob:login"); await next.ready()
    return { leaked, afterLogout: next.read(CONSOLE_CACHE_PATHS[0]) ?? null }
  })
  expect(result).toEqual({ leaked: null, afterLogout: null })
})

test("expired snapshots cannot be restored", async ({ page }) => {
  await harness(page)
  const result = await page.evaluate(async () => {
    const { createConsoleCache, CONSOLE_CACHE_PATHS, CONSOLE_CACHE_TTL_MS } = await import("/cache.ts")
    let now = Date.now()
    const cache = createConsoleCache(undefined, () => now)
    cache.select("alice:login"); await cache.ready()
    cache.write(CONSOLE_CACHE_PATHS[0], { sessions: [] }); await cache.flush()
    now += CONSOLE_CACHE_TTL_MS
    sessionStorage.clear()
    const next = createConsoleCache(undefined, () => now)
    next.select("alice:login"); await next.ready()
    return next.read(CONSOLE_CACHE_PATHS[0]) ?? null
  })
  expect(result).toBeNull()
})

test("blocked IndexedDB is nonfatal and does not disable the memory cache", async ({ page }) => {
  await harness(page)
  const result = await page.evaluate(async () => {
    const { createConsoleCache, CONSOLE_CACHE_PATHS } = await import("/cache.ts")
    const { createIndexedDbPersistence } = await import("/indexed-db.ts")
    const blocked = { open() { throw new DOMException("Storage blocked", "SecurityError") } }
    const cache = createConsoleCache(undefined, Date.now, createIndexedDbPersistence(blocked))
    cache.select("alice:login"); await cache.ready()
    cache.write(CONSOLE_CACHE_PATHS[0], { sessions: [] }); await cache.flush()
    return cache.read(CONSOLE_CACHE_PATHS[0])
  })
  expect(result).toEqual({ sessions: [] })
})
