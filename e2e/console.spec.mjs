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

  // Connectors view (extracted module). Composio is not configured in e2e, so the
  // view shows its unavailable/empty state — the point is that it renders at all.
  await page.getByRole("button", { name: "Connectors", exact: true }).click()
  await expect(page.locator(".cx-page, .cx-empty-big, input[aria-label='Search connectors']").first()).toBeVisible()

  // Usage popup (extracted module) — credits are DB-backed, so balances load for real.
  await page.locator(".cx-usage").click()
  await expect(page.getByRole("dialog", { name: "Usage" })).toBeVisible()
  await expect(page.getByText("AI credits")).toBeVisible()
  await expect(page.getByText("This week")).toBeVisible()
})
