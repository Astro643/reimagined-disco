import assert from "node:assert/strict"
import { describe, it } from "node:test"

// kvTryIncrement is a single atomic upsert; its SQL (#>> '{}', ::jsonb cast, make_interval)
// only really runs against Postgres, so this suite skips unless DATABASE_URL is set.
const hasDb = Boolean(process.env.DATABASE_URL)

describe("kvTryIncrement", { skip: !hasDb }, () => {
  it("counts up to the limit, refuses beyond it, and survives concurrent bursts", async () => {
    const { initDb, pool } = await import("../app/lib/db.ts")
    const { kvTryIncrement, kvGet, kvDel } = await import("../app/lib/store.ts")
    await initDb()

    const stamp = Date.now()
    const key = `test:kvinc:${stamp}`
    const burstKey = `test:kvinc:${stamp}:burst`
    try {
      const limit = 3
      assert.equal(await kvTryIncrement(key, limit, 60), true) // 1
      assert.equal(await kvTryIncrement(key, limit, 60), true) // 2
      assert.equal(await kvTryIncrement(key, limit, 60), true) // 3 — at the limit
      assert.equal(await kvTryIncrement(key, limit, 60), false) // refused
      assert.equal(await kvGet<number>(key), 3)

      // Ten racing increments against a limit of 3: exactly three may win.
      const results = await Promise.all(
        Array.from({ length: 10 }, () => kvTryIncrement(burstKey, limit, 60)),
      )
      assert.equal(results.filter(Boolean).length, limit)
      assert.equal(await kvGet<number>(burstKey), limit)
    } finally {
      await kvDel(key)
      await kvDel(burstKey)
      await pool.end()
    }
  })
})
