import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"

// Same disposable CI database as the workspace suites, with an isolated schema and pool.
// Never fall back to DATABASE_URL: a developer's real account data must not be touched.
const testUrl = process.env.WORKSPACE_TEST_DATABASE_URL

test("credit ledger persistence and spending limits", { skip: !testUrl }, async t => {
  const { Pool } = await import("pg")
  const admin = new Pool({ connectionString: testUrl })
  const schema = "credits_" + randomUUID().replaceAll("-", "")
  let appPool: import("pg").Pool | undefined
  const previousUrl = process.env.DATABASE_URL
  try {
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const url = new URL(testUrl!)
  url.searchParams.set("options", "-csearch_path=" + schema)
  process.env.DATABASE_URL = url.toString()
  const db = await import("../app/lib/db.ts")
  appPool = db.pool
  const credits = await import("../app/lib/credits.ts")
  const q = (text: string, values: unknown[] = []) => db.pool.query(text, values)
  const seed = async (user: string, delta: number, kind = "debit", at = new Date()) => {
    await q("INSERT INTO credit_ledger (user_id,delta_cents,kind,reason,created_at) VALUES ($1,$2,$3,'fixture',$4)", [user, delta, kind, at])
  }
    await db.initDb()
    await t.test("anchors are idempotent and new accounts receive both plan allowances", async () => {
      await credits.ensureCreditAnchor("new")
      const before = (await q("SELECT anchored_at FROM credit_anchor WHERE user_id='new'")).rows[0].anchored_at
      await Promise.all(Array.from({ length: 8 }, () => credits.ensureCreditAnchor("new")))
      const rows = (await q("SELECT anchored_at FROM credit_anchor WHERE user_id='new'")).rows
      assert.equal(rows.length, 1)
      assert.equal(rows[0].anchored_at.getTime(), before.getTime())
      assert.deepEqual(await credits.creditBalances("new", "free"), { weekCents: 250, monthCents: 1000, weeklyGrantCents: 250, monthlyGrantCents: 1000 })
      assert.deepEqual(await credits.creditBalances("new", "trial"), { weekCents: 1200, monthCents: 5000, weeklyGrantCents: 1200, monthlyGrantCents: 5000 })
    })
    await t.test("racing debits cannot both spend the final cents; refusals write nothing", async () => {
      await credits.ensureCreditAnchor("race")
      await seed("race", -249)
      const results = await Promise.all(Array.from({ length: 12 }, () => credits.debitCredits("race", "free", 1, "model_turn", "run-race")))
      assert.equal(results.filter(r => r.ok).length, 1)
      assert.equal(results.filter(r => !r.ok).length, 11)
      const rows = (await q("SELECT delta_cents,kind,reason,run_id FROM credit_ledger WHERE user_id='race' AND reason='model_turn'")).rows
      assert.deepEqual(rows, [{ delta_cents: -1, kind: "debit", reason: "model_turn", run_id: "run-race" }])
      assert.equal((await credits.creditBalances("race", "free")).weekCents, 0)
      assert.equal((await credits.creditBalances("race", "free")).monthCents, 750)
      assert.match(results.find(r => !r.ok)!.detail!, /AI credits are used up/)
    })
    await t.test("monthly exhaustion refuses spending even with weekly headroom", async () => {
      // Anchor 20 days ago: old debits remain in the first month, but not this week.
      const anchor = new Date(Date.now() - 20 * 86400000)
      await q("INSERT INTO credit_anchor (user_id,anchored_at) VALUES ('monthly',$1)", [anchor])
      await seed("monthly", -999, "debit", new Date(anchor.getTime() + 86400000))
      assert.deepEqual(await credits.debitCredits("monthly", "free", 2, "denied"), {
        ok: false, weekLeft: 250, monthLeft: 1,
        detail: "AI credits are used up for this cycle (250¢ left this week, 1¢ this month on the free plan)",
      })
      assert.deepEqual(await credits.debitCredits("monthly", "free", 1, "last-cent"), { ok: true, weekLeft: 249, monthLeft: 0 })
      assert.equal((await credits.debitCredits("monthly", "free", 1, "denied")).ok, false)
      assert.equal((await q("SELECT id FROM credit_ledger WHERE user_id='monthly' AND reason='denied'")).rowCount, 0)
    })
    await t.test("cycle windows include their boundary; adjustments count and grants do not", async () => {
      const anchor = new Date(Date.now() - 20 * 86400000)
      await q("INSERT INTO credit_anchor (user_id,anchored_at) VALUES ('windows',$1)", [anchor])
      const { weekStart, monthStart } = credits.creditCycle(anchor)
      await seed("windows", -100, "debit", new Date(monthStart.getTime() - 1))
      await seed("windows", -80, "debit", monthStart)
      await seed("windows", -30, "debit", new Date(weekStart.getTime() - 1))
      await seed("windows", -20, "debit", weekStart)
      await seed("windows", -10, "adjust")
      await seed("windows", 5, "adjust")
      await seed("windows", 9999, "grant")
      await seed("other", -9999)
      assert.deepEqual(await credits.creditBalances("windows", "free"), { weekCents: 225, monthCents: 865, weeklyGrantCents: 250, monthlyGrantCents: 1000 })
      await seed("windows", -2000, "adjust")
      const balance = await credits.creditBalances("windows", "free")
      assert.equal(balance.weekCents, 0)
      assert.equal(balance.monthCents, 0)
      assert.equal((await credits.debitCredits("windows", "free", 1, "overdrawn")).ok, false)
    })
    await t.test("exempt, invalid, and fractional charges never create accidental debits", async () => {
      assert.deepEqual(await credits.debitCredits("", "free", 100, "guest"), { ok: true, weekLeft: 0, monthLeft: 0 })
      assert.deepEqual(await credits.debitCredits("operator", "operator", 100, "operator"), { ok: true, weekLeft: 0, monthLeft: 0 })
      assert.equal((await q("SELECT id FROM credit_ledger WHERE user_id IN ('','operator')")).rowCount, 0)
      assert.equal((await q("SELECT user_id FROM credit_anchor WHERE user_id IN ('','operator')")).rowCount, 0)
      for (const amount of [0, -1, NaN, Infinity, -Infinity, 0.9]) {
        assert.deepEqual(await credits.debitCredits("amounts", "free", amount, "no-charge"), { ok: true, weekLeft: 250, monthLeft: 1000 })
      }
      assert.equal((await q("SELECT id FROM credit_ledger WHERE user_id='amounts'")).rowCount, 0)
      assert.deepEqual(await credits.debitCredits("amounts", "free", 3.9, "fraction"), { ok: true, weekLeft: 247, monthLeft: 997 })
      const row = (await q("SELECT delta_cents,run_id FROM credit_ledger WHERE user_id='amounts'")).rows[0]
      assert.deepEqual(row, { delta_cents: -3, run_id: null })
    })
    await t.test("recent usage is owner-scoped, bounded, and stable for timestamp ties", async () => {
      await q("INSERT INTO credit_ledger (user_id,delta_cents,kind,reason,created_at) SELECT 'history',-1,'debit','row-'||n,'2026-01-01T00:00:00Z' FROM generate_series(1,60) n")
      const expected = (await q("SELECT id FROM credit_ledger WHERE user_id='history' ORDER BY created_at DESC,id DESC LIMIT 10")).rows.map(r => String(r.id))
      const recent = await credits.recentDebits("history")
      assert.deepEqual(recent.map(r => String(r.id)), expected)
      assert.equal((await credits.recentDebits("history", 1000)).length, 50)
      assert.equal((await credits.recentDebits("history", 0)).length, 1)
      assert.equal((await credits.recentDebits("history", 2.9)).length, 2)
      assert.deepEqual(await credits.recentDebits("unknown"), [])
      assert.deepEqual(await credits.recentDebits(""), [])
    })
    await t.test("daily run quotas are atomic, owner-scoped, and exclude old runs", async () => {
      await q(`INSERT INTO "user" (id,name,email) VALUES ('quota','Quota','quota@example.test'),('quota-other','Other','quota-other@example.test')`)
      await q("INSERT INTO runs (id,user_id,prompt,status,created_at) VALUES ('old-quota','quota','old','completed',now()-interval '25 hours')")
      const attempts = await Promise.all(Array.from({ length: 10 }, (_, i) => db.createRunWithinLimit('quota-'+i,'quota','agent','test',{},3)))
      assert.equal(attempts.filter(Boolean).length, 3)
      assert.equal((await q("SELECT id FROM runs WHERE user_id='quota' AND created_at>now()-interval '24 hours'")).rowCount, 3)
      assert.equal(await db.createRunWithinLimit('quota-over','quota','agent','test',{},3), false)
      assert.equal(await db.createRunWithinLimit('quota-other-run','quota-other','agent','test',{},3), true)
      assert.equal((await q("SELECT id FROM runs WHERE id='quota-over'")).rowCount, 0)
    })
    await t.test("sandbox usage adds concurrently without losing seconds or charging negative time", async () => {
      const day = (await q("SELECT current_date::text AS day")).rows[0].day
      await q("INSERT INTO sandbox_usage (user_id,day,seconds) VALUES ('time',$1::date-1,999)", [day])
      assert.equal(await db.sandboxSecondsToday('time'), 0)
      await Promise.all(Array.from({ length: 10 }, () => db.addSandboxSeconds('time', 2.9)))
      await db.addSandboxSeconds('time', -10)
      const today = await db.sandboxSecondsToday('time')
      const endDay = (await q("SELECT current_date::text AS day")).rows[0].day
      if (endDay === day) assert.equal(today, 20)
      // A midnight rollover may split charges across days; the total must still be exact.
      assert.equal(Number((await q("SELECT sum(seconds) AS total FROM sandbox_usage WHERE user_id='time'")).rows[0].total), 1019)
      assert.equal(await db.sandboxSecondsToday('another-user'), 0)
      assert.equal((await q("SELECT seconds FROM sandbox_usage WHERE user_id='time' AND day=$1::date-1", [day])).rows[0].seconds, 999)
    })
  } finally {
    try {
      await appPool?.end()
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    } finally {
      await admin.end()
      if (previousUrl === undefined) Reflect.deleteProperty(process.env, "DATABASE_URL")
      else process.env.DATABASE_URL = previousUrl
    }
  }
})
