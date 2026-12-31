// Durable copy of live run events. emitRunEvent stays database-free (see run-events.ts), so
// this module subscribes to it and flushes each run's recent tail to goal_kv — debounced,
// because every write is a billed query. When a browser opens the event stream,
// streamRun loads the persisted tail and seeds the in-memory feed, so live progress
// survives a deploy restart instead of going silent until the next status poll.
// Best-effort throughout: polling the status endpoint remains the source of truth.

import { kvGet, kvSet } from "./store.ts"
import { createEventTailWriter } from "./event-tail.ts"
import { setRunEventSink, type StampedEvent } from "./run-events.ts"

// Matches FEED_BUFFER in run-events.ts: only the recent tail is worth replaying.
const MAX_EVENTS = 60
const FLUSH_MS = 2_500
const TTL_SECONDS = 24 * 60 * 60

const keyFor = (runId: string) => `run_events:${runId}`
const appendTail = createEventTailWriter(
  (runId) => kvGet<StampedEvent[]>(keyFor(runId)),
  (runId, events) => kvSet(keyFor(runId), events, { ex: TTL_SECONDS }),
)

interface Pending {
  events: StampedEvent[]
  timer?: ReturnType<typeof setTimeout>
}

const pending = new Map<string, Pending>()

async function flush(runId: string) {
  const entry = pending.get(runId)
  if (!entry) return
  pending.delete(runId)
  clearTimeout(entry.timer)
  try {
    await appendTail(runId, entry.events)
  } catch {
    // Live progress is best-effort; the status poll covers a missed flush.
  }
}

export function installRunEventLog(): void {
  setRunEventSink((runId, stamped) => {
    let entry = pending.get(runId)
    if (!entry) {
      entry = { events: [] }
      pending.set(runId, entry)
    }
    entry.events.push(stamped)
    if (entry.events.length > MAX_EVENTS) entry.events.splice(0, entry.events.length - MAX_EVENTS)
    if (stamped.event.type === "done") void flush(runId)
    else {
      clearTimeout(entry.timer)
      entry.timer = setTimeout(() => void flush(runId), FLUSH_MS)
      entry.timer.unref?.()
    }
  })
}

export async function loadRunEvents(runId: string): Promise<StampedEvent[]> {
  const events = await kvGet<StampedEvent[]>(keyFor(runId)).catch(() => null)
  return Array.isArray(events) ? events : []
}
