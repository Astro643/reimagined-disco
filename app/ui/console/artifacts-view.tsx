// Artifact presentation only; account-scoped fetching and cancellation stay in the controller.
import { on } from "remix/component"
import { ICON, ic } from "./icons.tsx"
import { fmtSize, stamp } from "./shared.ts"

interface ArtifactsViewProps {
  list: { id: string; name: string; size: number; ts: number; href: string }[]
  artSearch: string
  artNewest: boolean
  artLayout: "grid" | "list"
  artifactsLoading: boolean
  artifactsAt: number
  artifactsError: string
  artifactsCursor: string | null
  artifactsRetryMore: boolean
  accountArtifacts: unknown[]
  busy: boolean
  chatBusy: boolean
  uploading: number
  updateArtifactQuery: (value: string) => void
  toggleOrder: () => void
  setLayout: (value: "grid" | "list") => void
  openArtifact: (file: { name: string; href: string }) => void
  startNewSession: () => void
  loadArtifacts: (more?: boolean) => unknown
  placeholder: (label: string) => ReturnType<typeof ic>
}

export function artifactsView({
  list, artSearch, artNewest, artLayout, artifactsLoading, artifactsAt, artifactsError,
  artifactsCursor, artifactsRetryMore, accountArtifacts, busy, chatBusy, uploading,
  updateArtifactQuery, toggleOrder, setLayout, openArtifact, startNewSession, loadArtifacts, placeholder,
}: ArtifactsViewProps) {
    return (
      <div class="cx-page">
        <h1 class="cx-page-h">Artifacts</h1>
        <div class="cx-field" style={{ marginTop: "22px" }}>
          {ic(ICON.search)}
          <input type="search" placeholder="Search artifacts" aria-label="Search artifacts" maxLength={200} value={artSearch} mix={on("input", (event) => updateArtifactQuery(event.currentTarget.value))} />
        </div>
        <div class="cx-tools-bar">
          <span class="grow" />
          <button class="cx-iconpill" type="button" aria-label={artNewest ? "Sorted newest first. Switch to oldest first." : "Sorted oldest first. Switch to newest first."} title={artNewest ? "Newest first" : "Oldest first"} mix={on("click", () => { toggleOrder() })}>
            {ic(ICON.filter)}
          </button>
          <div class="cx-viewtog" role="group" aria-label="Layout">
            <button type="button" aria-label="Grid" aria-pressed={artLayout === "grid" ? "true" : "false"} mix={on("click", () => { setLayout("grid") })}>{ic(ICON.grid)}</button>
            <button type="button" aria-label="List" aria-pressed={artLayout === "list" ? "true" : "false"} mix={on("click", () => { setLayout("list") })}>{ic(ICON.rows)}</button>
          </div>
        </div>
        {list.length ? (
          <div class={artLayout === "list" ? "cx-art-grid list" : "cx-art-grid"}>
            {list.map((a) => {
              const body = (
                <>
                  <span class="cx-art-ic">{ic(ICON.doc)}</span>
                  <div>
                    <b title={a.name}>{a.name}</b>
                    <small>{fmtSize(a.size)} · {stamp(a.ts)}</small>
                  </div>
                </>
              )
              return a.href ? (
                <button key={a.id} class="cx-art" type="button" mix={on("click", () => openArtifact(a))}>
                  {body}
                </button>
              ) : (
                <div key={a.id} class="cx-art">
                  {body}
                </div>
              )
            })}
          </div>
        ) : (
          (artifactsLoading && !artifactsAt) || artifactsError ? null : <div class="cx-empty-big">
            {ic(ICON.shapes)}
            <h3>{artSearch.trim() ? "No matching artifacts" : "No artifacts"}</h3>
              <p>{artSearch.trim() ? "Try another search or clear it to see all artifacts." : "Files Controller creates will appear here."}</p>
              {artSearch.trim() ? <button class="cx-btn-dark" type="button" mix={on("click", () => updateArtifactQuery(""))}>Clear search</button> : (
                <button class="cx-btn-dark" type="button" disabled={busy || chatBusy || uploading > 0} mix={on("click", startNewSession)}>Start a session</button>
              )}
          </div>
        )}
        {artifactsLoading && !artifactsAt && !accountArtifacts.length ? placeholder("Loading artifacts") : null}
        {artifactsError ? <p role="alert">{artifactsError} <button class="cx-btn-line" type="button" mix={on("click", () => void loadArtifacts(artifactsRetryMore))}>Retry</button></p> : null}
        {artifactsCursor && !artifactsError ? <button class="cx-btn-line" type="button" disabled={artifactsLoading} mix={on("click", () => void loadArtifacts(true))}>Load more</button> : null}
      </div>
    )
  }


export interface ArtifactPreview { name: string; href: string; text: string; loading: boolean; error?: string }

export function artifactPreviewView(artPreview: ArtifactPreview | null, closeArtifact: () => void, refresh: () => void, openArtifact: (file: { name: string; href: string }) => void, previewCap: number) {
  return artPreview ? (
          <div class="cx-modal" role="dialog" aria-modal="true" aria-label={artPreview.name} mix={on("click", (event) => { if (event.target === event.currentTarget) { closeArtifact(); refresh() } })}>
            <div class="cx-artview">
              <header>
                <b title={artPreview.name}>{artPreview.name}</b>
                <span>
                  <a class="cx-btn-dark" href={artPreview.href} download={artPreview.name}>Download</a>
                  <button class="cx-ib" type="button" aria-label="Close" mix={on("click", () => { closeArtifact(); refresh() })}>{ic(ICON.x)}</button>
                </span>
              </header>
              {artPreview.loading ? <p class="cx-artview-loading">Loading…</p> : artPreview.error ? <p role="alert">{artPreview.error} <button class="cx-btn-line" type="button" mix={on("click", () => { if (artPreview) openArtifact(artPreview) })}>Retry</button></p> : (
                <pre>{artPreview.text.length > previewCap
                  ? artPreview.text.slice(0, previewCap) + `\n\n… preview truncated — use Download for the full file (${artPreview.text.length.toLocaleString()} characters)`
                  : artPreview.text}</pre>
              )}
            </div>
          </div>
        ) : null
}
