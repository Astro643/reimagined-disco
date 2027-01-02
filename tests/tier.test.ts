import * as assert from "remix/assert"
import { describe, it } from "remix/test"

import { canClaimTrial, effectivePlan, TRIAL_DAYS } from "../app/lib/tier.ts"

const day = 86_400_000

describe("effectivePlan", () => {
  it("is null for nobody and for users with no plan", () => {
    assert.equal(effectivePlan(null), null)
    assert.equal(effectivePlan(undefined), null)
    assert.equal(effectivePlan({}), null)
  })

  it("passes a free plan through", () => {
    assert.equal(effectivePlan({ plan: "free" }), "free")
  })

  it("keeps an active trial", () => {
    assert.equal(effectivePlan({ plan: "trial", trialEndsAt: new Date(Date.now() + day) }), "trial")
    assert.equal(effectivePlan({ plan: "trial", trialEndsAt: new Date(Date.now() + day).toISOString() }), "trial")
  })

  it("treats an expired trial as no plan, even before the hourly sweeper runs", () => {
    assert.equal(effectivePlan({ plan: "trial", trialEndsAt: new Date(Date.now() - 1000) }), null)
  })
})

describe("trial", () => {
  it("can be claimed once per account", () => {
    assert.equal(canClaimTrial({ trialUsed: false }), true)
    assert.equal(canClaimTrial(null), true)
    assert.equal(canClaimTrial({ trialUsed: true }), false)
  })

  it("lasts a positive whole number of days", () => {
    assert.ok(Number.isInteger(TRIAL_DAYS) && TRIAL_DAYS > 0)
  })
})

import { intFromEnv, planKind } from "../app/lib/tier.ts"

describe("planKind", () => {
  it("works out which cap applies, treating an expired trial as no plan", () => {
    assert.equal(planKind({ plan: "free" }), "free")
    assert.equal(planKind({ plan: "trial", trialEndsAt: new Date(Date.now() + day) }), "trial")
    assert.equal(planKind({ plan: "trial", trialEndsAt: new Date(Date.now() - 1000) }), null)
    assert.equal(planKind(null), null)
  })

  it("intFromEnv falls back on unset or nonsense values", () => {
    assert.equal(intFromEnv("NOT_SET_ANYWHERE", 7), 7)
    process.env.INT_FROM_ENV_TEST = "abc"
    try {
      assert.equal(intFromEnv("INT_FROM_ENV_TEST", 7), 7)
    } finally {
      delete process.env.INT_FROM_ENV_TEST
    }
  })
})
