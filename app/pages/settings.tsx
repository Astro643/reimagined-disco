import type { Handle } from "remix/component"

import type { PageMeta } from "../lib/page.ts"
import { Layout } from "../ui/chrome.tsx"
import { SubmitButton } from "../ui/submit-button.tsx"

export const meta: PageMeta = {
  title: "Settings · Controller",
  robots: "noindex",
  styles: ["/site.css"],
}

export interface SettingsPageProps {
  email: string
  plan: "trial" | "free"
  guildName: string | null
  runCount: number
  // Connected apps (Composio). null when the feature is off or could not be read; otherwise one row per offered app.
  apps: { toolkit: string; connected: boolean; noAuth?: boolean }[] | null
  // Open-access mode only: every toolkit Composio offers, for the connect picker's autocomplete.
  appCatalog?: { slug: string; name: string; noAuth?: boolean }[] | null
  // True only when the connector scope is open to any catalog app; user plans are normally list-scoped.
  appCatalogOpen?: boolean
  appsError?: boolean
  // Recent failures recorded for this account (runs, sweeps), newest first.
  errors?: { ts: number; context: string; message: string }[]
  notice?: string
  error?: string
}

const APP_NAMES: Record<string, string> = {
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  googledrive: "Google Drive",
  github: "GitHub",
  slack: "Slack",
  notion: "Notion",
  linear: "Linear",
}
const appName = (toolkit: string) => APP_NAMES[toolkit] ?? toolkit
// Last-resort label for a slug nobody gave a name: "my_app" -> "My app".
const humanize = (slug: string) => {
  const words = slug.replace(/[_-]+/g, " ").trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : slug
}

// Section header inside a card: serif title on the left, faint mono index on the right.
function CardHead(handle: Handle<{ id: string; title: string; index: string }>) {
  return () => (
    <div class="st-head">
      <h2 id={handle.props.id}>{handle.props.title}</h2>
      <span class="st-num" aria-hidden="true">{handle.props.index}</span>
    </div>
  )
}

export function SettingsPage(handle: Handle<SettingsPageProps>) {
  return () => {
    const p = handle.props
    return (
      <Layout plain>
        <div class="page st">
          <h1>{"Settings"}</h1>
          <p class="lead">{"Account, connections and data."}</p>
          {p.notice ? <p class="auth-ok" role="status">{p.notice}</p> : null}
          {p.error ? <p class="auth-err" role="alert">{p.error}</p> : null}

          <div class="st-grid">
            <section class="wl-card" aria-labelledby="st-account">
              <CardHead id="st-account" title="Account" index="01" />
              <div class="st-meta">
                <code>{p.email}</code>
                <span class="tier-badge">{p.plan === "trial" ? "Trial" : "Free"} plan</span>
              </div>
              <p>
                <a href="/plan">{"Change plan"}</a>
              </p>
              <form method="post" action="/settings/change-email" class="wl-inline">
                <label class="wl-label">
                  {"New email"}
                  <input type="email" name="email" autoComplete="email" required />
                </label>
                <label class="wl-label">
                  {"Password"}
                  <input type="password" name="password" autoComplete="current-password" required />
                </label>
                <SubmitButton buttonClass="btn btn-sm" label="Change email" pendingLabel="Sending…" />
              </form>
            </section>

            <section class="wl-card" aria-labelledby="st-onboarding">
              <CardHead id="st-onboarding" title="Onboarding" index="02" />
              <p>{"Take the Console tour again."}</p>
              <p><a class="btn btn-sm" href="/welcome">{"Replay onboarding"}</a></p>
            </section>

            {p.apps ? (
              <section class="wl-card st-wide" id="apps" aria-labelledby="st-apps">
                <CardHead id="st-apps" title="Connectors" index="03" />
                <p>
                  {"During a run, Controller can send, change or delete items in connected accounts without asking first. Disconnecting removes the sign-in from Composio."}
                </p>
                {p.plan === "free" ? <p class="wl-note">{"Free accounts can request additional connectors from the Console (limited per account); Trial is unlimited."}</p> : null}
                {p.appsError ? <p class="auth-err">{"Could not load your apps right now."}</p> : null}
                <ul class="wl-app-grid">
                  {p.apps.map((app) => {
                    const name =
                      p.appCatalog?.find((entry) => entry.slug === app.toolkit)?.name ?? appName(app.toolkit)
                    const label = name === app.toolkit ? humanize(app.toolkit) : name
                    return (
                      <li key={app.toolkit} class="wl-app">
                        <span class="wl-app-name" title={app.toolkit}>{label}</span>
                        <span class="st-app-act">
                          {app.noAuth ? <span class="st-state st-state-dim">{"No sign-in needed"}</span> : null}
                          {!app.noAuth && app.connected ? <span class="st-state">{"Connected"}</span> : null}
                          {!app.noAuth && app.connected ? (
                            <form method="post" action="/settings/apps/disconnect">
                              <input type="hidden" name="toolkit" value={app.toolkit} />
                              <SubmitButton buttonClass="btn btn-sm" label="Disconnect" pendingLabel="Disconnecting…" />
                            </form>
                          ) : !app.noAuth ? (
                            // Every unconnected row here is one the plan may use (Free sees only its allowed
                            // apps), so Connect always applies. A link, not a form: the sign-in happens on
                            // another site, which a form post's redirect may not reach.
                            <a class="btn btn-sm" href={`/settings/apps/connect?app=${encodeURIComponent(app.toolkit)}`}>
                              {"Connect"}
                            </a>
                          ) : null}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                {p.appCatalog?.length && p.appCatalogOpen ? (
                  // Open access: pick any Composio app by name. The datalist gives autocomplete without JS;
                  // the connect route is a GET link, so a plain get-form reaches it same-origin.
                  <div class="st-more">
                    <h3 class="st-h3">{"Connect another app"}</h3>
                    <form method="get" action="/settings/apps/connect" class="st-search">
                      <label class="wl-label">
                        {"Search apps"}
                        <input type="text" name="app" list="app-catalog" placeholder="app name or slug" autoComplete="off" required />
                        <datalist id="app-catalog">
                          {p.appCatalog.map((entry) => (
                            <option key={entry.slug} value={entry.name}>
                              {entry.noAuth ? "No sign-in needed" : ""}
                            </option>
                          ))}
                        </datalist>
                      </label>
                      <button class="btn btn-sm" type="submit">
                        {"Connect"}
                      </button>
                    </form>
                  </div>
                ) : null}
              </section>
            ) : null}

            <section class="wl-card" aria-labelledby="st-server">
              <CardHead id="st-server" title="Discord (optional)" index="04" />
              {p.guildName ? (
                <div class="st-split">
                  <div class="st-server-info">
                    <p class="st-guild">{p.guildName}</p>
                    <p class="wl-note">{"The bot stays in your server until you remove it in Discord."}</p>
                  </div>
                  <form method="post" action="/settings/unlink">
                    <SubmitButton buttonClass="btn btn-sm" label="Disconnect server" pendingLabel="Disconnecting…" />
                  </form>
                </div>
              ) : (
                <>
                  <p class="wl-note">{"Not connected."}</p>
                  <p>
                    <a class="btn btn-sm" href="/welcome?connect=1#connect">{"Connect a server"}</a>
                  </p>
                </>
              )}
            </section>

            <section class="wl-card" aria-labelledby="st-export">
              <CardHead id="st-export" title="Download your data" index="05" />
              <p>
                {"A JSON file of your account, runs, chats, schedules and files. Long histories include recent records only."}
              </p>
              <p>
                <a class="btn btn-sm" href="/settings/export" download="controller-data.json">{"Download my data"}</a>
              </p>
            </section>

            <section class="wl-card" aria-labelledby="st-runs">
              <CardHead id="st-runs" title="Delete run history" index="06" />
              <p>
                {`${p.runCount} stored run${p.runCount === 1 ? "" : "s"}. Deletes conversations, run history and generated files, and cancels active work. Schedules stay. Actions already taken are not undone.`}
              </p>
              <form method="post" action="/settings/delete-runs" class="wl-inline">
                <label class="wl-check">
                  <input type="checkbox" name="confirm" value="yes" required />
                  {"Delete all my run history"}
                </label>
                <SubmitButton buttonClass="btn btn-sm wl-danger" label="Delete history" pendingLabel="Deleting…" />
              </form>
            </section>

            {p.errors?.length ? (
              <section class="wl-card st-wide" aria-labelledby="st-errors">
                <CardHead id="st-errors" title="Recent errors" index="07" />
                <p class="wl-note">{"The last few failures on your account. If something looks wrong, this is the first place to check."}</p>
                <ul class="st-errors">
                  {p.errors.slice(0, 8).map((entry) => (
                    <li key={entry.ts + entry.context}>
                      <code>{new Date(entry.ts).toLocaleString()}</code>
                      <span>{entry.context}</span>
                      <p>{entry.message}</p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section class="wl-card wl-danger-zone st-wide" aria-labelledby="st-delete">
              <CardHead id="st-delete" title="Delete account" index="08" />
              <p>
                {"Permanently deletes your account and its data, and cancels running work. Shared blueprints remain, and actions already taken are not undone."}
              </p>
              <form method="post" action="/settings/delete-account" class="wl-stack">
                <label class="wl-label">
                  {"Password"}
                  <input type="password" name="password" autoComplete="current-password" required />
                </label>
                <label class="wl-label">
                  {"Type DELETE to confirm"}
                  <input name="confirm" autoComplete="off" spellcheck={false} placeholder="DELETE" required />
                </label>
                <div>
                  <SubmitButton buttonClass="btn btn-sm wl-danger" label="Delete my account" pendingLabel="Deleting…" />
                </div>
              </form>
            </section>
          </div>

          <div class="st-foot">
            <p class="wl-note">{`Signed in as `}<code>{p.email}</code></p>
            <form method="post" action="/logout">
              <SubmitButton buttonClass="btn btn-sm" label="Sign out" pendingLabel="Signing out…" />
            </form>
          </div>
        </div>
      </Layout>
    )
  }
}
