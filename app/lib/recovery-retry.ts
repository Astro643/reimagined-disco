// Database startup and recovery are allowed to outlast a cold-start outage.
// Callers must fence in-process work so retrying a partially successful scan is safe.
export async function retryRecovery(
  recover: () => Promise<void>,
  report: (error: unknown, attempt: number) => void,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try { await recover(); return }
    catch (error) {
      report(error, attempt)
      await wait(Math.min(30_000, attempt * 5_000))
    }
  }
}

// Only a never-started blueprint is safe to dispatch automatically. An unknown tool
// outcome must be surfaced for review, not retried as if no side effect happened.
export function canResumeUnstartedBlueprint(nodes: ReadonlyArray<{ status: string }>): boolean {
  return nodes.every((node) => node.status === "pending")
}
