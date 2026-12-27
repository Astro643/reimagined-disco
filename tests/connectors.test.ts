import * as assert from "remix/assert"
import { describe, it } from "remix/test"

import { COMMON_CONNECTORS, matchToolkit, pickConnectors } from "../app/lib/connectors.ts"
import { TRIAL_TOOLKITS } from "../app/lib/composio-config.ts"

describe("pickConnectors", () => {
  it("shows common apps first in curated order with their state", () => {
    const rows = pickConnectors({ catalog: null, scope: null, connected: new Set(["gmail"]) })
    assert.equal(rows.length, COMMON_CONNECTORS.length)
    assert.equal(rows[0]?.slug, "gmail")
    assert.equal(rows[0]?.common, true)
    assert.equal(rows[0]?.connected, true)
    assert.equal(rows[1]?.connected, false)
    assert.ok(rows.every((row) => row.available))
  })

  it("drops common apps Composio does not carry and sorts the rest alphabetically", () => {
    const catalog = [
      { slug: "zoom", name: "Zoom" },
      { slug: "beta_app", name: "Beta App" },
      { slug: "alpha_app", name: "Alpha App" },
    ]
    const rows = pickConnectors({ catalog, scope: null, connected: new Set() })
    assert.ok(!rows.some((row) => row.slug === "gmail"))
    assert.deepEqual(rows.map((row) => row.slug), ["zoom", "alpha_app", "beta_app"])
    assert.equal(rows[0]?.common, true)
    assert.equal(rows[1]?.common, false)
  })

  it("marks apps outside a fixed plan list as unavailable", () => {
    const rows = pickConnectors({
      catalog: [...COMMON_CONNECTORS, { slug: "zendesk", name: "Zendesk" }],
      scope: ["gmail", "notion"],
      connected: new Set(),
    })
    assert.deepEqual(rows.filter((row) => row.available).map((row) => row.slug), ["gmail", "notion"])
    assert.equal(rows.at(-1)?.slug, "zendesk")
    assert.equal(rows.at(-1)?.available, false)
  })

  it("hides catalog apps Composio cannot connect (no managed auth, not no-auth)", () => {
    const rows = pickConnectors({
      catalog: [
        { slug: "gmail", name: "Gmail" },
        { slug: "managed_app", name: "Managed App", managedAuth: true },
        { slug: "custom_auth_app", name: "Custom Auth App", managedAuth: false },
        { slug: "open_app", name: "Open App", noAuth: true, managedAuth: false },
      ],
      scope: null,
      connected: new Set(),
    })
    assert.deepEqual(rows.map((row) => row.slug), ["gmail", "managed_app", "open_app"])
    assert.equal(rows.find((row) => row.slug === "managed_app")?.connectable, true)
    assert.equal(rows.find((row) => row.slug === "open_app")?.connectable, true)
    assert.ok(!rows.some((row) => row.slug === "custom_auth_app"))
  })

  it("has no duplicate slugs", () => {
    assert.equal(new Set(COMMON_CONNECTORS.map((app) => app.slug)).size, COMMON_CONNECTORS.length)
  })

  it("matches the Trial connector allowlist exactly", () => {
    assert.deepEqual(COMMON_CONNECTORS.map((app) => app.slug), TRIAL_TOOLKITS)
  })
})

describe("matchToolkit", () => {
  const catalog = [
    { slug: "gmail", name: "Gmail" },
    { slug: "googlecalendar", name: "Google Calendar" },
    { slug: "one_drive", name: "OneDrive", noAuth: false },
    { slug: "figma", name: "Figma", noAuth: true },
  ]

  it("matches by exact slug or exact name, case-insensitively", () => {
    assert.equal(matchToolkit(catalog, "gmail")?.slug, "gmail")
    assert.equal(matchToolkit(catalog, "GMAIL")?.slug, "gmail")
    assert.equal(matchToolkit(catalog, "Google Calendar")?.slug, "googlecalendar")
    assert.equal(matchToolkit(catalog, "  gmail  ")?.slug, "gmail")
  })

  it("matches names with spaces and punctuation removed", () => {
    assert.equal(matchToolkit(catalog, "google calendar")?.slug, "googlecalendar")
    assert.equal(matchToolkit(catalog, "Google-Calendar!")?.slug, "googlecalendar")
    assert.equal(matchToolkit(catalog, "one drive")?.slug, "one_drive")
  })

  it("returns the catalog row so callers get slug and noAuth", () => {
    assert.equal(matchToolkit(catalog, "figma")?.noAuth, true)
    assert.equal(matchToolkit(catalog, "gmail")?.noAuth, undefined)
  })

  it("returns null for unknown or empty queries", () => {
    assert.equal(matchToolkit(catalog, "my obscure internal tool"), null)
    assert.equal(matchToolkit(catalog, "   "), null)
    assert.equal(matchToolkit(catalog, "mail"), null) // substring is not a match
  })
})
