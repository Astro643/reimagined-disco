// Self-service data deletion. Anything still running is cancelled first (and its sandbox and browser session shut
// down), so deleting history or an account never leaves a run working on a server for someone who has left.
import { activeRunIdsFor, assertAccountDeletionToken, cancelActiveBlueprintRunsFor, deleteAccountData, deleteFinishedRunsFor, markAccountDeleting, requestRunCancel } from "./db.ts"
import { endRunBox } from "./box.ts"
import { closeBrowserTab } from "./agent-tools.ts"
import { resolveRunControl } from "./runner.ts"
import { composioEnabled } from "./composio-config.ts"

async function stopActiveRuns(userId: string, token?: string) {
  const current = () => token ? assertAccountDeletionToken(userId, token) : Promise.resolve()
  await current()
  for (const runId of await cancelActiveBlueprintRunsFor(userId, token)) {
    await current()
    closeBrowserTab(runId)
    await endRunBox(runId).catch(() => {})
  }
  for (const runId of await activeRunIdsFor(userId, token)) {
    await current()
    await requestRunCancel(runId)
    resolveRunControl(runId) // wakes a run that is waiting for an approval
    closeBrowserTab(runId)
    await endRunBox(runId).catch(() => {})
  }
}

// Deletes every run (prompts, plans, step logs, results). Returns how many were removed.
export async function deleteRunHistory(userId: string): Promise<number> {
  await stopActiveRuns(userId)
  return deleteFinishedRunsFor(userId)
}

// Deletes the account and everything stored for it.
export async function deleteAccount(userId: string, email: string): Promise<void> {
  const token = await markAccountDeleting(userId, true)
  try {
    await stopActiveRuns(userId, token)
    // Remove connected-app authorizations first. If this fails, preserve local data for a retry.
    if (composioEnabled()) {
      const { deleteAllConnections } = await import("./composio.ts")
      await assertAccountDeletionToken(userId, token)
      try { await deleteAllConnections(userId) }
      catch { await assertAccountDeletionToken(userId, token); await deleteAllConnections(userId) }
    }
    await deleteAccountData(userId, email, token)
  } catch (error) {
    await markAccountDeleting(userId, false, token).catch(() => {})
    throw error
  }
}
