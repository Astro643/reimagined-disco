// Connector and skill presentation; connection requests remain account-scoped in the controller.
import { on } from "remix/component"
import { ICON, ic } from "./icons.tsx"
import { connectorBlurb, type ConnectorItem } from "./shared.ts"
import { SKILLS } from "./skills.ts"

type PluginCategory = "all" | "common" | "more"
interface PluginsViewProps {
  pluginSearch: string
  pluginTab: "plugins" | "skills"
  pluginScope: "discover" | "installed"
  pluginCat: PluginCategory
  connectors: { state: "idle" | "loading" | "ready" | "error"; enabled: boolean; canRequest: boolean; items: ConnectorItem[] }
  connectorRequestPending: string
  requestedConnectors: ReadonlySet<string>
  connectorRequestMessage: string
  connectorRequestIsError: boolean
  connectorRequestRetry: string
  connectorRequestKey: (value: string) => string
  requestConnector: (name: string) => unknown
  loadConnectors: (force?: boolean) => unknown
  useSkill: (name: string) => void
  placeholder: (label: string) => ReturnType<typeof ic>
  setSearch: (value: string) => void
  setTab: (value: "plugins" | "skills") => void
  setScope: (value: "discover" | "installed") => void
  setCategory: (value: PluginCategory) => void
}

export function pluginsView({ pluginSearch, pluginTab, pluginScope, pluginCat, connectors,
  connectorRequestPending, requestedConnectors, connectorRequestMessage, connectorRequestIsError, connectorRequestRetry,
  connectorRequestKey, requestConnector, loadConnectors, useSkill, placeholder,
  setSearch, setTab, setScope, setCategory,
}: PluginsViewProps) {
    const onTypeKey = (event: KeyboardEvent) => {
      const current = pluginTab === "plugins" ? 0 : 1
      const next = event.key === "ArrowRight" ? (current + 1) % 2
        : event.key === "ArrowLeft" ? (current + 1) % 2
        : event.key === "Home" ? 0 : event.key === "End" ? 1 : null
      if (next === null) return
      event.preventDefault()
      const button = event.currentTarget as HTMLButtonElement
      button.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
      setTab(next === 0 ? "plugins" : "skills")
    }
    const query = connectorRequestKey(pluginSearch)
    const matches = connectors.items
      .filter((c) => !query || c.name.toLowerCase().includes(query) || c.slug.includes(query))
      .filter((c) => pluginScope === "discover" || c.connected)
      .filter((c) => pluginCat === "all" || (pluginCat === "common" ? c.common : !c.common))
    const common = matches.filter((c) => c.common)
    const more = matches.filter((c) => !c.common)
    const card = (item: ConnectorItem) => {
      const requestKey = connectorRequestKey(item.name)
      return (
        <article class="cx-card" key={item.slug}>
          <span class="cx-card-ic" aria-hidden="true">{item.name.slice(0, 1)}</span>
          <div>
            <b>{item.name}{item.connected ? ic(ICON.check) : null}</b>
            <p>{connectorBlurb(item)}</p>
            {item.common && !item.connected ? <span class="cx-tag">Popular {ic(ICON.external)}</span> : null}
          </div>
          {item.connected ? (
            <span class="cx-card-act ok text" title="Connected">{ic(ICON.check)}</span>
          ) : !item.available ? (
            item.connectable === false ? null : connectors.canRequest ? (
              <button class="cx-card-act text" type="button" disabled={Boolean(connectorRequestPending) || requestedConnectors.has(requestKey)} aria-label={"Request connector: " + item.name} mix={on("click", () => void requestConnector(item.name))}>
                {requestedConnectors.has(requestKey) ? "Requested" : connectorRequestPending === requestKey ? "Sending…" : "Request"}
              </button>
            ) : (
              <span class="cx-card-act text">Trial</span>
            )
          ) : item.noAuth ? (
            <span class="cx-card-act text">No sign-in</span>
          ) : (
            <a class="cx-card-act" href={"/settings/apps/connect?app=" + encodeURIComponent(item.slug)} aria-label={"Connect " + item.name}>
              {ic(ICON.plus)}
            </a>
          )}
        </article>
      )
    }
    return (
      <div class="cx-page">
        <div class="cx-page-head">
          <div>
            <h1 class="cx-page-h">Connectors</h1>
          </div>
          <a class="cx-btn-dark" href="/settings?apps=1">
            {ic(ICON.plug)}
            Manage connectors
          </a>
        </div>
        {pluginTab === "skills" ? null : (
        <div class="cx-field">
          {ic(ICON.search)}
          <input type="search" placeholder="Search connectors" aria-label="Search connectors" value={pluginSearch} mix={on("input", (event) => { setSearch(event.currentTarget.value) })} />
        </div>
        )}
        <div class="cx-chiprow">
          <div class="cx-tabs" role="tablist" aria-label="Type">
            <button id="cx-connectors-tab" type="button" role="tab" aria-controls="cx-connectors-panel" tabIndex={pluginTab === "plugins" ? 0 : -1} aria-selected={pluginTab === "plugins" ? "true" : "false"} mix={[on("click", () => { setTab("plugins") }), on("keydown", (event) => onTypeKey(event))]}>Connectors</button>
            <button id="cx-skills-tab" type="button" role="tab" aria-controls="cx-skills-panel" tabIndex={pluginTab === "skills" ? 0 : -1} aria-selected={pluginTab === "skills" ? "true" : "false"} mix={[on("click", () => { setTab("skills") }), on("keydown", (event) => onTypeKey(event))]}>Skills</button>
          </div>
          {pluginTab === "skills" ? null : (
            <>
          <span class="cx-sep" />
          <div class="cx-tabs" role="group" aria-label="Scope">
            <button type="button" aria-pressed={pluginScope === "discover" ? "true" : "false"} mix={on("click", () => { setScope("discover") })}>Discover</button>
            <button type="button" aria-pressed={pluginScope === "installed" ? "true" : "false"} mix={on("click", () => { setScope("installed") })}>Installed</button>
          </div>
          <label class="cx-select">
            <select aria-label="Category" mix={on("change", (event) => { setCategory(event.currentTarget.value as PluginCategory) })}>
              <option value="all" selected={pluginCat === "all"}>All categories</option>
              <option value="common" selected={pluginCat === "common"}>Popular</option>
              <option value="more" selected={pluginCat === "more"}>More connectors</option>
            </select>
            {ic(ICON.down)}
          </label>
            </>
          )}
        </div>
          <div id="cx-skills-panel" role="tabpanel" aria-labelledby="cx-skills-tab" hidden={pluginTab !== "skills"} tabIndex={0}>
          <div class="cx-cards">
            {SKILLS.map((skill) => (
              <div key={skill.name} class="cx-card">
                <div>
                  <b>{skill.name}</b>
                  <p>{skill.text}</p>
                </div>
                <button class="cx-btn-line" type="button" aria-label={"Use " + skill.name} mix={on("click", () => useSkill(skill.name))}>Use</button>
              </div>
            ))}
          </div>
          </div>
          <div id="cx-connectors-panel" role="tabpanel" aria-labelledby="cx-connectors-tab" hidden={pluginTab !== "plugins"} tabIndex={0}>
            {connectors.state === "loading" && !connectors.items.length ? placeholder("Loading connectors") : null}
            {connectors.state === "error" ? (
              <div class="cx-empty-big">
                {ic(ICON.sparkle)}
                <h3>Could not load connectors</h3>
                <p>Check your connection, then try again.</p>
                <button class="cx-btn-dark" type="button" mix={on("click", () => void loadConnectors(true))}>Try again</button>
              </div>
            ) : null}
            {connectors.state === "ready" && !connectors.enabled ? (
              <div class="cx-empty-big">
                {ic(ICON.sparkle)}
                <h3>Connectors are not available yet</h3>
                <p>Connected apps are switched off right now. Web search, code and file uploads still work.</p>
              </div>
            ) : null}
            {common.length ? (
              <>
                <h2 class="cx-cat">Popular</h2>
                <div class="cx-cards">{common.map(card)}</div>
              </>
            ) : null}
            {more.length ? (
              <>
                <h2 class="cx-cat">More connectors</h2>
                <div class="cx-cards">{more.map(card)}</div>
              </>
            ) : null}
            {connectors.state === "ready" && connectors.enabled && !matches.length ? (
              <div class="cx-empty-big">
                {ic(ICON.plug)}
                <h3>{pluginScope === "installed" ? "Nothing connected yet" : "No matching connectors"}</h3>
                <p>{pluginScope === "installed" ? "Connect an app from Discover and it will show up here." : "Try a different search."}</p>
              </div>
            ) : null}
            {connectorRequestMessage ? (
              <p class="cp-empty" role={connectorRequestIsError ? "alert" : "status"}>
                {connectorRequestMessage}
                {connectorRequestIsError && connectorRequestRetry ? (
                  <button type="button" class="cp-hint-act" mix={on("click", () => void requestConnector(connectorRequestRetry))}>
                    {"Try again"}
                  </button>
                ) : null}
              </p>
            ) : null}
          </div>
      </div>
    )
  }

