import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { creditCycle, creditExempt, creditGrants, estimatePlanCents, remainingCents } from "../app/lib/credits.ts"

describe("creditGrants", () => {
  it("gives Free $2.50/week + $10/month and Trial $12/week + $50/month", () => {
    assert.deepEqual(creditGrants("free"), { weekly: 250, monthly: 1000 })
    assert.deepEqual(creditGrants("trial"), { weekly: 1200, monthly: 5000 })
    assert.deepEqual(creditGrants(null), { weekly: 250, monthly: 1000 })
    assert.deepEqual(creditGrants("operator"), { weekly: 250, monthly: 1000 })
  })
})

describe("creditExempt", () => {
  it("exempts the operator and missing users only", () => {
    assert.equal(creditExempt("u1", "operator"), true)
    assert.equal(creditExempt(null, "free"), true)
    assert.equal(creditExempt("u1", "free"), false)
    assert.equal(creditExempt("u1", "trial"), false)
  })
})

describe("creditCycle", () => {
  it("returns week and month windows containing now", () => {
    const anchor = new Date("2026-01-15T10:00:00Z")
    const now = new Date("2026-02-20T12:00:00Z")
    const { weekStart, monthStart } = creditCycle(anchor, now)
    assert.ok(weekStart.getTime() <= now.getTime())
    assert.ok(monthStart.getTime() <= now.getTime())
    assert.ok(now.getTime() - weekStart.getTime() < 7 * 24 * 60 * 60 * 1000)
    assert.ok(now.getTime() - monthStart.getTime() < 31 * 24 * 60 * 60 * 1000)
  })

  it("clamps month ends like Postgres intervals (Jan 31 anchor)", () => {
    const anchor = new Date("2026-01-31T00:00:00Z")
    const { monthStart } = creditCycle(anchor, new Date("2026-03-05T00:00:00Z"))
    // Second cycle should start Feb 28 (clamped), third Mar 31 — Mar 5 sits in the Feb-anchored month.
    assert.equal(monthStart.toISOString().slice(0, 10), "2026-02-28")
  })
})

describe("remainingCents", () => {
  it("never shows a negative balance", () => {
    assert.equal(remainingCents(250, 100), 150)
    assert.equal(remainingCents(250, 300), 0)
  })
})

describe("estimatePlanCents", () => {
  it("prices plan + turns + critic plus per-tool costs", () => {
    const est = estimatePlanCents([{ tool: "sandbox_web_search" }, { tool: "sandbox_exec" }], "free")
    assert.equal(est, 6 + 2 * 3 + 3 + 10 + 30)
    assert.ok(estimatePlanCents([], "free") > 0)
  })
})

describe("credit boundary regressions", () => {
  it("renews exactly at the weekly boundary, not a millisecond before", () => {
    const anchor = new Date("2026-01-01T12:30:00Z")
    const boundary = new Date(anchor.getTime() + 7 * 86400000)
    assert.equal(creditCycle(anchor, new Date(boundary.getTime() - 1)).weekStart.getTime(), anchor.getTime())
    assert.equal(creditCycle(anchor, boundary).weekStart.getTime(), boundary.getTime())
    assert.equal(creditCycle(anchor, new Date(boundary.getTime() + 1)).weekStart.getTime(), boundary.getTime())
  })

  it("clamps leap February and restores the original day in March", () => {
    // Use local constructors because monthly cycles use calendar arithmetic in the server time zone.
    const anchor = new Date(2024, 0, 31, 12)
    const feb = new Date(2024, 1, 29, 12)
    assert.equal(creditCycle(anchor, new Date(feb.getTime() - 1)).monthStart.getTime(), anchor.getTime())
    assert.equal(creditCycle(anchor, feb).monthStart.getTime(), feb.getTime())
    const march = new Date(2024, 2, 31, 12)
    assert.equal(creditCycle(anchor, march).monthStart.getTime(), march.getTime())
    assert.equal(creditCycle(anchor, new Date(2025, 1, 28, 12)).monthStart.getTime(), new Date(2025, 1, 28, 12).getTime())
  })

  it("does not mutate the anchor or move starts before it", () => {
    const anchor = new Date("2026-01-31T00:00:00Z")
    const before = anchor.getTime()
    const cycle = creditCycle(anchor, new Date(before - 1000))
    assert.equal(cycle.weekStart.getTime(), before)
    assert.equal(cycle.monthStart.getTime(), before)
    assert.equal(anchor.getTime(), before)
  })

  it("preserves integer-cent precision and credit adjustments", () => {
    assert.equal(remainingCents(250, 249), 1)
    assert.equal(remainingCents(250, 250), 0)
    assert.equal(remainingCents(250, -5), 255)
    assert.equal(creditExempt("", "trial"), true)
    assert.equal(creditExempt(undefined, "free"), true)
  })

  it("estimates mixed tool premiums without charging unknown tools", () => {
    const tools = ["sandbox_web_search", "sandbox_research", "sandbox_browse", "sandbox_exec", "http_request", "composio_execute", "composio_write", "unknown"]
    const steps = tools.map(tool => ({ tool }))
    const expected = 9 + 3 * tools.length + 10 + 150 + 75 + 30 + 3 + 4 + 4
    assert.equal(estimatePlanCents(steps, "free"), expected)
    assert.equal(estimatePlanCents(steps, "trial"), expected)
    assert.equal(estimatePlanCents([]), 9)
    assert.deepEqual(steps.map(step => step.tool), tools)
  })
})
