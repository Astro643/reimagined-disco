import assert from "node:assert/strict"
import { test } from "node:test"
import { retryRecovery, canResumeUnstartedBlueprint } from "../app/lib/recovery-retry.ts"

test("recovery survives more than ten failures and caps backoff", async () => {
  let attempts = 0
  const reported: number[] = []
  const delays: number[] = []
  await retryRecovery(async () => { if (++attempts <= 12) throw new Error("database unavailable") },
    (_error, attempt) => { reported.push(attempt) }, async ms => { delays.push(ms) })
  assert.equal(attempts, 13)
  assert.equal(reported.length, 12)
  assert.deepEqual(delays.slice(0, 3), [5000, 10000, 15000])
  assert.equal(Math.max(...delays), 30000)
})

test("successful recovery neither reports nor sleeps", async () => {
  let calls = 0
  await retryRecovery(async () => { calls++ }, () => assert.fail("unexpected report"), async () => assert.fail("unexpected delay"))
  assert.equal(calls, 1)
})

test("blueprint recovery never replays started or completed tool actions", () => {
  assert.equal(canResumeUnstartedBlueprint([{ status: "pending" }, { status: "pending" }]), true)
  for (const status of ["running", "ok", "failed", "skipped"]) {
    assert.equal(canResumeUnstartedBlueprint([{ status: "pending" }, { status }]), false)
  }
})
