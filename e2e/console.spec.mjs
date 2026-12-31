import { test, expect } from "@playwright/test"
import { readFile } from "node:fs/promises"

const password = "Browser-test-password-729!"

// Signup → email verification → free plan → onboarding skip → storage consent.
// Lands on the open Console, same path account.spec.mjs proves end to end.
async function signUpToConsole(page) {
  const email = `console-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`
  await page.goto("/signup")
  await page.getByLabel("Email", { exact: true }).fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Create account", exact: true }).click()
  await expect(page).toHaveURL(/\/verify/)
  await expect.poll(async () => (await readFile(".e2e-mails.jsonl", "utf8")).includes(email)).toBe(true)
  const mails = (await readFile(".e2e-mails.jsonl", "utf8")).trim().split("\n").map((line) => JSON.parse(line))
  const mail = mails.find((mail) => mail.to.address === email)
  const link = mail.html.match(/href="([^"]*\/api\/auth\/verify-email[^"]*)"/)
  expect(link, "a real verification URL was generated").toBeTruthy()
  await page.goto(link[1].replaceAll("&amp;", "&"))
  await page.getByRole("button", { name: "Start free", exact: true }).click()
  await expect(page).toHaveURL(/\/\?console=1/, { timeout: 30_000 })
  await page.getByRole("button", { name: "Skip", exact: true }).click()
  await page.getByRole("button", { name: "Accept all", exact: true }).click()
  return email
}

test("guest console opens with composer and free-message note", async ({ page }) => {
  await page.goto("/?console=1")
  const console_ = page.getByRole("dialog", { name: "Console" })
  await expect(console_).toBeVisible()
  // First visit asks guests for a cookie choice; Reject keeps nothing on the device.
  // The card renders after hydration, so wait for it rather than probing isVisible().
  const reject = page.getByRole("button", { name: "Reject", exact: true })
  const note = page.getByText(/free messages left/)
  await expect(reject.or(note)).toBeVisible()
  if (await reject.isVisible()) await reject.click()
  await expect(note).toBeVisible()
  await expect(page.locator(".cx-ta")).toBeVisible()
})

test("console dock views render for a signed-in free account", async ({ page }) => {
  test.setTimeout(120_000)
  let failCredits = true
  await page.route("**/api/controller/credits", async route => {
    const response = await route.fetch()
    if (failCredits) await route.fulfill({ response, status: 503, json: { detail: "Balances temporarily unavailable" } })
    else await route.fulfill({ response })
  })
  await signUpToConsole(page)
  const console_ = page.getByRole("dialog", { name: "Console" })
  await expect(console_).toBeVisible()

  // Home hero with the composer.
  await expect(page.getByRole("heading", { name: "What should we work on?" })).toBeVisible()

  // Search workspace view (extracted module).
  await page.getByRole("button", { name: "Search workspace", exact: true }).click()
  await expect(page.getByLabel("Search sessions and artifacts")).toBeVisible()
  await expect(page.getByText("Nothing saved yet")).toBeVisible()

  // Automations view.
  await page.getByRole("button", { name: "Automations", exact: true }).click()
  await expect(page.getByText("No automations yet")).toBeVisible()

  // Artifacts view (extracted module).
  await page.getByRole("button", { name: "Artifacts", exact: true }).click()
  await expect(page.getByRole("heading", { name: "No artifacts" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Start a session", exact: true })).toBeVisible()
  await page.getByLabel("Search artifacts", { exact: true }).fill("not-an-existing-artifact")
  await expect(page.getByRole("heading", { name: "No matching artifacts" })).toBeVisible()
  await page.getByRole("button", { name: "Clear search", exact: true }).click()
  await expect(page.getByLabel("Search artifacts", { exact: true })).toHaveValue("")
  await expect(page.getByRole("heading", { name: "No artifacts", exact: true })).toBeVisible()

  // Connectors view (extracted module). Composio is not configured in e2e, so the
  // view shows its unavailable/empty state — the point is that it renders at all.
  await page.getByRole("button", { name: "Connectors", exact: true }).click()
  await expect(page.locator(".cx-page, .cx-empty-big, input[aria-label='Search connectors']").first()).toBeVisible()

  const connectorTab = page.getByRole("tab", { name: "Connectors", exact: true })
  const skillsTab = page.getByRole("tab", { name: "Skills", exact: true })
  await connectorTab.focus()
  await page.keyboard.press("ArrowRight")
  await expect(skillsTab).toBeFocused()
  await expect(skillsTab).toHaveAttribute("aria-selected", "true")
  await expect(skillsTab).toHaveAttribute("tabindex", "0")
  await expect(connectorTab).toHaveAttribute("tabindex", "-1")
  await expect(page.getByRole("tabpanel", { name: "Skills", exact: true })).toBeVisible()
  await page.keyboard.press("Home")
  await expect(connectorTab).toBeFocused()
  await expect(page.getByRole("tabpanel", { name: "Connectors", exact: true })).toBeVisible()
  await page.keyboard.press("ArrowLeft")
  await expect(skillsTab).toBeFocused()
  await page.keyboard.press("End")
  await expect(skillsTab).toBeFocused()
  await page.keyboard.press("Home")
  await page.getByRole("group", { name: "Scope", exact: true }).getByRole("button", { name: "Installed", exact: true }).click()
  await expect(page.getByRole("button", { name: "Installed", exact: true })).toHaveAttribute("aria-pressed", "true")

  // A first-load failure must become an actionable error, not an endless spinner.
  await page.locator(".cx-usage").click()
  await expect(page.getByRole("dialog", { name: "Usage" })).toBeVisible()
  await expect(page.getByText("AI credits")).toBeVisible()
  await expect(page.getByRole("dialog", { name: "Usage" }).getByRole("alert")).toBeVisible()
  await expect(page.getByText("Loading balances…", { exact: true })).toHaveCount(0)
  failCredits = false
  await page.getByRole("dialog", { name: "Usage" }).getByRole("button", { name: "Retry", exact: true }).click()
  await expect(page.getByText("This week", { exact: true })).toBeVisible()
  await expect(page.getByText(/Last updated/)).toBeVisible()
  // Hold a real user submission at the network boundary, without calling a model.
  await page.locator(".cx-usage").click()
  await page.getByRole("button", { name: "Artifacts", exact: true }).click()
  await page.getByRole("button", { name: "Start a session", exact: true }).click()
  let release
  const pending = new Promise(resolve => { release = resolve })
  let submissionHeld = false
  const hold = async route => { submissionHeld = true; await pending; await route.abort() }
  await page.route("**/api/controller/chat", hold)
  await page.route("**/api/controller/agent/preview", hold)
  await page.route("**/api/controller/workspace/search?*", async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { results: [
      { entryType: "artifact", id: "preview.txt", runId: "fixture-run", title: "Preview while working", prompt: "", snippet: "Preview", status: "completed", ts: Date.now() },
      { entryType: "chat", id: "fixture-chat", title: "Saved conversation", prompt: "", snippet: "Session", status: "completed", ts: Date.now() },
    ], nextCursor: null } })
  })
  await page.route("**/api/controller/agent/output/fixture-run/preview.txt", route => route.fulfill({ status: 200, contentType: "text/plain", body: "Read-only preview" }))
  try {
    await page.locator(".cx-ta").fill("Summarize this fixture request")
    await page.locator(".cx-ta").press("Enter")
    await expect.poll(() => submissionHeld).toBe(true)
    await page.getByRole("button", { name: "Search workspace", exact: true }).click()
    await page.getByLabel("Search sessions and artifacts").fill("fixture")
    await expect(page.getByText("A request is in progress. Session switching is paused; artifact previews remain available.", { exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: /Saved conversation/ })).toBeDisabled()
    const preview = page.getByRole("button", { name: /Preview while working/ })
    await expect(preview).toBeEnabled()
    await preview.click()
    await expect(page.getByRole("dialog", { name: "Preview while working", exact: true })).toContainText("Read-only preview")
    await page.getByRole("button", { name: "Close", exact: true }).click()
    await expect(page.getByRole("button", { name: /Saved conversation/ })).toBeDisabled()
  } finally { release() }

})
