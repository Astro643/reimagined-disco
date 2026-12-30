import { test, expect } from "@playwright/test"

// Public pages must keep rendering — a broken import or bad prop shows up here
// long before it reaches a user.
const pages = [
  ["/docs", "Docs"],
  ["/announcements", "Announcements"],
  ["/about", "About"],
  ["/privacy", "Privacy Policy"],
  ["/terms", "Terms of Service"],
  ["/login", "The future"],
  ["/signup", "The future"],
  ["/forgot", "The future"],
]

for (const [path, heading] of pages) {
  test(`${path} renders`, async ({ page }) => {
    const response = await page.goto(path)
    expect(response?.status()).toBe(200)
    await expect(page.locator("h1, h2").first()).toBeVisible()
    await expect(page.locator("h1, h2").first()).toContainText(heading)
  })
}

test("/ opens the Console for a guest", async ({ page }) => {
  const response = await page.goto("/")
  expect(response?.status()).toBe(200)
  await expect(page.getByRole("dialog", { name: "Console" })).toBeVisible()
})
