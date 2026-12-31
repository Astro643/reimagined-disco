// Search result presentation; owner-scoped requests remain in the Console controller.
import { on } from "remix/component"
import type { WorkspaceSearchResult } from "../../lib/workspace-search.ts"
import { ICON, ic } from "./icons.tsx"
import { stamp, type RunSession } from "./shared.ts"

interface WorkspaceSearchViewProps {
  workspaceQuery: string
  workspaceSearchError: string
  workspaceSearchRetryMore: boolean
  workspaceSearchLoading: boolean
  workspaceResults: WorkspaceSearchResult[]
  workspaceCursor: string | null
  searchAt: number
  busy: boolean
  chatBusy: boolean
  updateWorkspaceQuery: (value: string) => void
  searchWorkspace: (more?: boolean) => unknown
  openArtifact: (file: { name: string; href: string }) => void
  openRunSession: (session: RunSession) => void
  placeholder: (label: string) => ReturnType<typeof ic>
}

export function workspaceSearchView({
  workspaceQuery, workspaceSearchError, workspaceSearchRetryMore, workspaceSearchLoading,
  workspaceResults, workspaceCursor, searchAt, busy, chatBusy, updateWorkspaceQuery,
  searchWorkspace, openArtifact, openRunSession, placeholder,
}: WorkspaceSearchViewProps) {
  return (
    <div class="cx-page cx-workspace-search">
      <h1 class="cx-page-h">Search workspace</h1>
      <div class="cx-field" style={{ marginTop: "20px" }}>
        {ic(ICON.search)}
        <input type="search" aria-label="Search sessions and artifacts" placeholder="Search sessions and artifacts" maxLength={200} value={workspaceQuery} mix={on("input", (event) => updateWorkspaceQuery(event.currentTarget.value))} />
      </div>
      {workspaceSearchError ? <p role="alert">{workspaceSearchError} <button class="cx-btn-line" type="button" mix={on("click", () => void searchWorkspace(workspaceSearchRetryMore))}>Retry</button></p> : null}
      {busy || chatBusy ? <p id="cx-workspace-switch-note" role="status">A request is in progress. Session switching is paused; artifact previews remain available.</p> : null}
      <div class="cx-workspace-results" aria-live="polite" aria-busy={workspaceSearchLoading ? "true" : "false"}>
        {workspaceResults.map((result) => (
          <button key={result.entryType + ":" + result.id} class="cx-workspace-result" type="button" disabled={(busy || chatBusy) && !(result.entryType === "artifact" && result.runId)} aria-describedby={busy || chatBusy ? "cx-workspace-switch-note" : undefined} mix={on("click", () => {
            if (result.entryType === "artifact" && result.runId) openArtifact({ name: result.title, href: `/api/controller/agent/output/${encodeURIComponent(result.runId)}/${encodeURIComponent(result.id)}` })
            else openRunSession({ id: result.id, prompt: result.prompt, title: result.title, status: result.status, kind: result.entryType === "chat" ? "chat" : result.entryType === "blueprint" ? "blueprint" : "agent", ts: result.ts })
          })}>
            <small>{result.entryType === "artifact" ? "Artifact" : result.entryType === "chat" ? "Conversation" : "Run"} · {stamp(result.ts)}</small>
            <b>{result.title}</b>
            <span>{result.snippet}</span>
          </button>
        ))}
        {workspaceSearchLoading && !searchAt && !workspaceResults.length ? placeholder("Searching") : !workspaceResults.length && !workspaceSearchError ? <div class="cx-empty">
          <b>{workspaceQuery.trim() ? "No matches" : "Nothing saved yet"}</b>
          <p>{workspaceQuery.trim() ? "Try a shorter phrase or a filename." : "Your saved sessions and generated files will appear here."}</p>
        </div> : null}
      </div>
      {workspaceCursor ? <button class="cx-btn-line" type="button" disabled={workspaceSearchLoading} mix={on("click", () => void searchWorkspace(true))}>Load more</button> : null}
    </div>
  )

}
