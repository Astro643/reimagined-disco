import * as assert from "remix/assert"
import { describe, it } from "remix/test"

import { MAX_AGENT_TURNS, MAX_PARALLEL_CALLS } from "../app/lib/agent.ts"
import {
  capToStepBudget,
  stepBudgetRoom,
  subagentQuotaOpen,
} from "../app/lib/runner.ts"
import { SUBAGENT_MAX_PER_RUN } from "../app/lib/subagent.ts"

const calls = (n: number) => Array.from({ length: n }, (_, i) => ({ tool: "t", label: `c${i}` }))

describe("stepBudgetRoom", () => {
  it("is the remaining turns up to MAX_AGENT_TURNS", () => {
    assert.equal(stepBudgetRoom(0), MAX_AGENT_TURNS)
    assert.equal(stepBudgetRoom(MAX_AGENT_TURNS - 1), 1)
  })

  it("never goes negative once the budget is spent", () => {
    assert.equal(stepBudgetRoom(MAX_AGENT_TURNS), 0)
    assert.equal(stepBudgetRoom(MAX_AGENT_TURNS + 5), 0)
  })
})

describe("capToStepBudget", () => {
  it("runs everything when the whole list fits the remaining budget", () => {
    const list = calls(3)
    const { batch, overflow } = capToStepBudget(list, 0)
    assert.deepEqual(batch, list)
    assert.deepEqual(overflow, [])
  })

  it("caps the batch to the remaining step budget and returns the rest as overflow", () => {
    const list = calls(MAX_PARALLEL_CALLS)
    const { batch, overflow } = capToStepBudget(list, MAX_AGENT_TURNS - 2)
    assert.equal(batch.length, 2)
    assert.deepEqual(overflow, list.slice(2))
    // batch + overflow reconstructs the input order exactly — nothing lost or reordered
    assert.deepEqual([...batch, ...overflow], list)
  })

  it("caps a burst larger than MAX_PARALLEL_CALLS to the budget, not the parallel cap", () => {
    // The "tools" burst path slices to the step budget only; the model parser already caps
    // calls at MAX_PARALLEL_CALLS, so the budget is the binding constraint near the limit.
    const list = calls(MAX_PARALLEL_CALLS)
    const { batch } = capToStepBudget(list, MAX_AGENT_TURNS - MAX_PARALLEL_CALLS)
    assert.equal(batch.length, MAX_PARALLEL_CALLS)
  })

  it("never lets a batch exceed MAX_AGENT_TURNS total steps", () => {
    for (let done = 0; done <= MAX_AGENT_TURNS; done++) {
      const { batch } = capToStepBudget(calls(MAX_PARALLEL_CALLS), done)
      assert.ok(done + batch.length <= MAX_AGENT_TURNS, `done=${done} batch=${batch.length}`)
    }
  })

  it("returns an empty batch with everything overflowing at zero room", () => {
    const list = calls(2)
    const { batch, overflow } = capToStepBudget(list, MAX_AGENT_TURNS)
    assert.deepEqual(batch, [])
    assert.deepEqual(overflow, list)
  })
})

describe("subagentQuotaOpen", () => {
  it("is open only for full-access plans with the toggle on and per-run cap remaining", () => {
    assert.equal(subagentQuotaOpen({ fullAccess: true, subagentsOff: false, used: 0 }), true)
    assert.equal(subagentQuotaOpen({ fullAccess: true, subagentsOff: false, used: SUBAGENT_MAX_PER_RUN - 1 }), true)
  })

  it("closes for non-full-access plans (Free never reaches the daily counter)", () => {
    assert.equal(subagentQuotaOpen({ fullAccess: false, subagentsOff: false, used: 0 }), false)
  })

  it("closes when the person switched Subagents off", () => {
    assert.equal(subagentQuotaOpen({ fullAccess: true, subagentsOff: true, used: 0 }), false)
  })

  it("closes once the per-run cap is spent", () => {
    assert.equal(subagentQuotaOpen({ fullAccess: true, subagentsOff: false, used: SUBAGENT_MAX_PER_RUN }), false)
    assert.equal(subagentQuotaOpen({ fullAccess: true, subagentsOff: false, used: SUBAGENT_MAX_PER_RUN + 3 }), false)
  })
})
