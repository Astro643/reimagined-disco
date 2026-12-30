import * as assert from "remix/assert"
import { afterEach, describe, it } from "remix/test"

import {
  claimStream,
  emitRunEvent,
  FEED_BUFFER,
  MAX_STREAMS_PER_USER,
  releaseStream,
  resetRunEventsForTests,
  seedRunEvents,
  sseFrame,
  subscribeRunEvents,
  type StampedEvent,
} from "../app/lib/run-events.ts"

afterEach(() => resetRunEventsForTests())

describe("run events", () => {
  it("delivers events to a listener in order, numbered from 1", () => {
    const seen: StampedEvent[] = []
    subscribeRunEvents("r1", 0, (e) => seen.push(e))
    emitRunEvent("r1", { type: "thinking" })
    emitRunEvent("r1", { type: "step_start", tool: "sandbox_exec", label: "run it", index: 0 })
    assert.deepEqual(seen.map((e) => e.seq), [1, 2])
    assert.deepEqual(seen.map((e) => e.event.type), ["thinking", "step_start"])
  })

  it("replays only what a reconnecting stream missed", () => {
    emitRunEvent("r2", { type: "thinking" })
    emitRunEvent("r2", { type: "resumed" })
    emitRunEvent("r2", { type: "thinking" })
    const sub = subscribeRunEvents("r2", 2, () => {})
    assert.deepEqual(sub.replay.map((e) => e.seq), [3])
  })

  it("keeps runs separate", () => {
    const seen: string[] = []
    subscribeRunEvents("a", 0, (e) => seen.push(e.event.type))
    emitRunEvent("b", { type: "thinking" })
    assert.deepEqual(seen, [])
  })

  it("tells a late subscriber the run already finished", () => {
    emitRunEvent("r3", { type: "done", status: "completed" })
    const sub = subscribeRunEvents("r3", 0, () => {})
    assert.equal(sub.finished, true)
    assert.equal(sub.replay.at(-1)?.event.type, "done")
  })

  it("stops delivering after unsubscribe", () => {
    const seen: number[] = []
    const sub = subscribeRunEvents("r4", 0, (e) => seen.push(e.seq))
    emitRunEvent("r4", { type: "thinking" })
    sub.unsubscribe()
    emitRunEvent("r4", { type: "thinking" })
    assert.deepEqual(seen, [1])
  })

  it("never lets a broken listener break the run that publishes", () => {
    const seen: number[] = []
    subscribeRunEvents("r5", 0, () => {
      throw new Error("boom")
    })
    subscribeRunEvents("r5", 0, (e) => seen.push(e.seq))
    emitRunEvent("r5", { type: "thinking" })
    emitRunEvent("r5", { type: "thinking" })
    assert.deepEqual(seen, [1, 2])
  })

  it("keeps a bounded buffer, dropping the oldest", () => {
    for (let i = 0; i < FEED_BUFFER + 10; i++) emitRunEvent("r6", { type: "thinking" })
    const sub = subscribeRunEvents("r6", 0, () => {})
    assert.equal(sub.replay.length, FEED_BUFFER)
    assert.equal(sub.replay[0].seq, 11)
  })
})

describe("seedRunEvents", () => {
  it("replays persisted events and continues the sequence", () => {
    const persisted: StampedEvent[] = [
      { seq: 3, event: { type: "step_start", tool: "sandbox_exec", label: "run", index: 0 } },
      { seq: 4, event: { type: "step_end", tool: "sandbox_exec", label: "run", ok: true, index: 0 } },
    ]
    seedRunEvents("seeded", persisted)
    const sub = subscribeRunEvents("seeded", 0, () => {})
    assert.deepEqual(sub.replay.map((s) => s.seq), [3, 4])
    emitRunEvent("seeded", { type: "thinking" })
    const late = subscribeRunEvents("seeded", 4, () => {})
    assert.deepEqual(late.replay.map((s) => s.seq), [5])
  })

  it("does not overwrite a feed this process already has", () => {
    emitRunEvent("live", { type: "thinking" })
    seedRunEvents("live", [{ seq: 9, event: { type: "done", status: "completed" } }])
    const sub = subscribeRunEvents("live", 0, () => {})
    assert.equal(sub.replay.length, 1)
    assert.equal(sub.finished, false)
  })

  it("marks a seeded tail that ended in done as finished", () => {
    seedRunEvents("done-run", [{ seq: 8, event: { type: "done", status: "failed" } }])
    const sub = subscribeRunEvents("done-run", 0, () => {})
    assert.equal(sub.finished, true)
    assert.equal(sub.replay[0].event.type, "done")
  })
})

describe("stream slots", () => {
  it("caps how many streams one person holds open", () => {
    for (let i = 0; i < MAX_STREAMS_PER_USER; i++) assert.equal(claimStream("u"), true)
    assert.equal(claimStream("u"), false)
    assert.equal(claimStream("someone-else"), true)
    releaseStream("u")
    assert.equal(claimStream("u"), true)
  })
})

describe("sseFrame", () => {
  it("writes one well-formed frame", () => {
    assert.equal(sseFrame("thinking", { type: "thinking" }, 7), 'id: 7\nevent: thinking\ndata: {"type":"thinking"}\n\n')
  })

  it("omits the id when there is none", () => {
    assert.equal(sseFrame("snapshot", { a: 1 }), 'event: snapshot\ndata: {"a":1}\n\n')
  })

  it("cannot be split by newlines inside the data", () => {
    const frame = sseFrame("step_end", { error: "line one\nline two\r\ndata: injected" }, 1)
    assert.equal(frame.split("\n\n").length, 2) // exactly one frame
    assert.equal(frame.split("\n").filter((line) => line.startsWith("data:")).length, 1)
  })
})
