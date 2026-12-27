// The apps the Console shows first: the ones most people connect. They are Composio toolkit slugs.
export const COMMON_CONNECTORS: { slug: string; name: string }[] = [
  { slug: "gmail", name: "Gmail" },
  { slug: "googlecalendar", name: "Google Calendar" },
  { slug: "googledrive", name: "Google Drive" },
  { slug: "googledocs", name: "Google Docs" },
  { slug: "googlesheets", name: "Google Sheets" },
  { slug: "slack", name: "Slack" },
  { slug: "notion", name: "Notion" },
  { slug: "github", name: "GitHub" },
  { slug: "outlook", name: "Outlook" },
  { slug: "one_drive", name: "OneDrive" },
  { slug: "microsoft_teams", name: "Microsoft Teams" },
  { slug: "linear", name: "Linear" },
  { slug: "jira", name: "Jira" },
  { slug: "asana", name: "Asana" },
  { slug: "trello", name: "Trello" },
  { slug: "hubspot", name: "HubSpot" },
  { slug: "salesforce", name: "Salesforce" },
  { slug: "dropbox", name: "Dropbox" },
  { slug: "zoom", name: "Zoom" },
  { slug: "airtable", name: "Airtable" },
  { slug: "clickup", name: "ClickUp" },
  { slug: "calendly", name: "Calendly" },
  { slug: "stripe", name: "Stripe" },
  { slug: "figma", name: "Figma" },
  { slug: "zendesk", name: "Zendesk" },
]

export interface ConnectorRow {
  slug: string
  name: string
  connected: boolean
  common: boolean
  noAuth: boolean
  // False when the person's plan cannot connect this app (Free is limited to a short list).
  available: boolean
  // False when Composio has no managed credentials for the app — it needs the user's own API keys
  // and cannot be connected through the hosted sign-in, so it is never offered.
  connectable: boolean
}

// Finds a catalog entry for a free-typed request: exact slug, exact name, or the same text with
// spaces/punctuation removed ("Google Calendar" → googlecalendar). Returns the catalog row so the
// caller gets slug + noAuth without a second lookup. Pure so it can be tested.
export function matchToolkit<T extends { slug: string; name: string }>(
  catalog: readonly T[],
  query: string,
): T | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const squashed = q.replace(/[^a-z0-9]+/g, "")
  return (
    catalog.find((entry) => entry.slug === q) ??
    catalog.find((entry) => entry.name.toLowerCase() === q) ??
    catalog.find((entry) => entry.slug === squashed) ??
    catalog.find((entry) => entry.name.toLowerCase().replace(/[^a-z0-9]+/g, "") === squashed) ??
    null
  )
}

// Pure so it can be tested: common apps come first in curated order, then the rest of the catalog alphabetically.
export function pickConnectors(opts: {
  catalog: readonly { slug: string; name: string; noAuth?: boolean; managedAuth?: boolean }[] | null
  scope: readonly string[] | null
  connected: ReadonlySet<string>
}): ConnectorRow[] {
  const catalog: readonly { slug: string; name: string; noAuth?: boolean; managedAuth?: boolean }[] = opts.catalog?.length ? opts.catalog : COMMON_CONNECTORS
  const bySlug = new Map(catalog.map((app) => [app.slug.toLowerCase(), app]))
  const commonSlugs = new Set(COMMON_CONNECTORS.map((app) => app.slug))
  const common = COMMON_CONNECTORS.flatMap((app) => {
    const entry = bySlug.get(app.slug)
    return entry ? [entry] : []
  })
  // Apps outside the curated list only appear when Composio can actually connect them: no-auth apps
  // need no sign-in, managed-auth apps have Composio-hosted OAuth. Everything else would dead-end.
  const connectable = (app: { noAuth?: boolean; managedAuth?: boolean }) => app.noAuth === true || app.managedAuth !== false
  const more = catalog
    .filter((app) => !commonSlugs.has(app.slug.toLowerCase()) && connectable(app))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
  const allowed = opts.scope === null ? null : new Set(opts.scope.map((slug) => slug.toLowerCase()))
  return [...common, ...more].map((app) => {
    const slug = app.slug.toLowerCase()
    return {
      slug,
      name: app.name,
      connected: opts.connected.has(slug),
      common: commonSlugs.has(slug),
      noAuth: app.noAuth === true,
      available: allowed === null || allowed.has(slug),
      connectable: connectable(app),
    }
  })
}
