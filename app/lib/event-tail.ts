import { FEED_BUFFER, type StampedEvent } from "./run-events.ts"

// Serialize read/merge/write per run so a slow flush cannot overwrite a newer one.
// Storage is read again after every flush; no unbounded history stays in memory.
export function createEventTailWriter(
  read: (runId: string) => Promise<StampedEvent[] | null>,
  write: (runId: string, events: StampedEvent[]) => Promise<unknown>,
) {
  const writes = new Map<string, Promise<void>>()
  return (runId: string, events: StampedEvent[]): Promise<void> => {
    const batch = [...events]
    const next = (writes.get(runId) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const previous = await read(runId)
      const bySeq = new Map<number, StampedEvent>()
      for (const event of [...(Array.isArray(previous) ? previous : []), ...batch]) bySeq.set(event.seq, event)
      const tail = [...bySeq.values()].sort((a, b) => a.seq - b.seq).slice(-FEED_BUFFER)
      await write(runId, tail)
    })
    writes.set(runId, next)
    const cleanup = () => { if (writes.get(runId) === next) writes.delete(runId) }
    void next.then(cleanup, cleanup)
    return next
  }
}
