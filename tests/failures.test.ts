import * as assert from "remix/assert"
import { describe, it } from "remix/test"

import { diagnoseRunFailure } from "../app/lib/failures.ts"

describe("diagnoseRunFailure", () => {
  it("classifies credit exhaustion", () => {
    const d = diagnoseRunFailure(new Error("Not enough AI credits remaining for this run."))
    assert.equal(d.kind, "credits")
    assert.match(d.message, /credits/i)
  })

  it("classifies a missing connection", () => {
    const d = diagnoseRunFailure(new Error("gmail is not connected. The person can connect it in Settings."))
    assert.equal(d.kind, "not_connected")
  })

  it("classifies timeouts and rate limits", () => {
    assert.equal(diagnoseRunFailure(new Error("request timed out")).kind, "timeout")
    assert.equal(diagnoseRunFailure(new Error("HTTP 429 too many requests")).kind, "rate_limited")
  })

  it("keeps the raw message for unknown errors and stores it as detail", () => {
    const d = diagnoseRunFailure(new Error("Missing agent plan."))
    assert.equal(d.kind, "unknown")
    assert.equal(d.message, "Missing agent plan.")
    assert.equal(d.detail, "Missing agent plan.")
  })

  it("handles non-Error throws", () => {
    const d = diagnoseRunFailure("plain string failure")
    assert.equal(d.kind, "unknown")
    assert.equal(d.message, "plain string failure")
  })
})
