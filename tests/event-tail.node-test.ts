import assert from "node:assert/strict"
import { test } from "node:test"
import { createEventTailWriter } from "../app/lib/event-tail.ts"
import { FEED_BUFFER, emitRunEvent, resetRunEventsForTests, seedRunEvents, subscribeRunEvents, type StampedEvent } from "../app/lib/run-events.ts"

const event = (seq: number): StampedEvent => ({ seq, event: { type: "thinking" } })

test("flushes retain earlier progress, including a completion-only flush and a new writer", async () => {
  const saved = new Map<string, StampedEvent[]>()
  const read = async (id: string) => saved.get(id) ?? null
  const write = async (id: string, events: StampedEvent[]) => { saved.set(id, events) }
  const append = createEventTailWriter(read, write)
  await append("run", [event(1), event(2)])
  await append("run", [event(3)])
  await createEventTailWriter(read, write)("run", [{ seq: 4, event: { type: "done", status: "completed" } }])
  assert.deepEqual(saved.get("run")?.map(e => e.seq), [1, 2, 3, 4])
  assert.equal(saved.get("run")?.at(-1)?.event.type, "done")
})

test("same-run writes serialize even when the first storage write is slow", async () => {
  let release!: () => void
  let entered!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const started = new Promise<void>(resolve => { entered = resolve })
  let saved: StampedEvent[] = []
  let reads = 0
  const append = createEventTailWriter(async () => { reads++; return saved }, async (_id, events) => {
    if (events.at(-1)?.seq === 1) { entered(); await gate }
    saved = events
  })
  const first = append("run", [event(1)])
  await started
  const second = append("run", [event(2)])
  await Promise.resolve()
  assert.equal(reads, 1)
  release()
  await Promise.all([first, second])
  assert.deepEqual(saved.map(e => e.seq), [1, 2])
})

test("tails stay bounded, deduplicate replayed events, and isolate runs", async () => {
  const saved = new Map<string, StampedEvent[]>()
  const append = createEventTailWriter(async id => saved.get(id) ?? null, async (id, es) => { saved.set(id, es) })
  await append("one", Array.from({ length: 100 }, (_, i) => event(i + 1)))
  await append("one", [event(100), event(101)])
  await append("two", [event(1)])
  assert.equal(saved.get("one")?.length, FEED_BUFFER)
  assert.equal(saved.get("one")?.[0].seq, 42)
  assert.deepEqual(saved.get("two")?.map(e => e.seq), [1])
})

test("a failed read never overwrites stored history and does not poison the next flush", async () => {
  let fail = true
  let saved = [event(1)]
  const append = createEventTailWriter(async () => { if (fail) throw new Error("offline"); return saved }, async (_id, es) => { saved = es })
  await assert.rejects(append("run", [event(2)]), /offline/)
  assert.deepEqual(saved.map(e => e.seq), [1])
  fail = false
  await append("run", [event(3)])
  assert.deepEqual(saved.map(e => e.seq), [1, 3])
})

test("recovery advances beyond a browser cursor ahead of the last durable flush", () => {
  resetRunEventsForTests()
  try {
    seedRunEvents("resume", [event(100)], 1000)
    const sub = subscribeRunEvents("resume", 103, () => {})
    assert.equal(sub.replay.length, 0)
    emitRunEvent("resume", { type: "done", status: "completed" })
    assert.deepEqual(subscribeRunEvents("resume", 103, () => {}).replay.map(e => e.seq), [1001])
    seedRunEvents("stream-first", [event(100)])
    seedRunEvents("stream-first", [event(100)], 1000)
    emitRunEvent("stream-first", { type: "thinking" })
    assert.equal(subscribeRunEvents("stream-first", 103, () => {}).replay[0].seq, 1001)
    seedRunEvents("read-failed", [], 2000)
    emitRunEvent("read-failed", { type: "thinking" })
    assert.equal(subscribeRunEvents("read-failed", 253, () => {}).replay[0].seq, 2001)
  } finally { resetRunEventsForTests() }
})
