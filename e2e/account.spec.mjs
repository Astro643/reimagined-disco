import { test, expect } from "@playwright/test"
import { readFile } from "node:fs/promises"

const password = "Browser-test-password-729!"
async function snapshots(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("controller-console-v1", 1)
    open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains("snapshots")) open.result.createObjectStore("snapshots") }
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction("snapshots", "readonly")
      const request = tx.objectStore("snapshots").getAll()
      request.onsuccess = () => resolve(request.result)
      tx.oncomplete = () => db.close()
    }
  }))
}

test("signup → real email token verification → free plan → provisioning → recovery → sign out/in → export → deletion", async ({ page, context }) => {
  const email = `journey-${Date.now()}@example.test`
  await page.goto("/signup")
  await page.getByLabel("Email", { exact: true }).fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Create account", exact: true }).click()
  await expect(page).toHaveURL(/\/verify/)
  await expect.poll(async () => (await readFile(".e2e-mails.jsonl", "utf8")).includes(email)).toBe(true)
  const mails = (await readFile(".e2e-mails.jsonl", "utf8")).trim().split("\n").map(line => JSON.parse(line))
  const mail = mails.find(mail => mail.to.address === email)
  const link = mail.html.match(/href="([^"]*\/api\/auth\/verify-email[^\"]*)"/)
  expect(link, "a real verification URL was generated").toBeTruthy()
  await page.goto(link[1].replaceAll("&amp;", "&"))
  await expect(page).toHaveURL(/\/plan/)
  await page.getByRole("button", { name: "Start free", exact: true }).click()
  await expect(page).toHaveURL(/\/\?console=1/, { timeout: 30_000 })
  await page.getByRole("button", { name: "Skip", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Cookies and storage", exact: true })).toBeVisible()
  // Provisioning may warm data in memory, but must not persist it before consent.
  expect(await snapshots(page)).toHaveLength(0)
  await page.getByRole("button", { name: "Accept all", exact: true }).click()
  // A fresh page exercises the persisted storage choice and normal account-scoped list loading.
  await page.reload()
  // The snapshot is written as lists load; poll until the sessions entry has landed in it
  // rather than asserting on whichever write happened to finish first.
  await expect.poll(async () => {
    const all = await snapshots(page)
    return all.length > 0 && JSON.parse(all[0])["/api/controller/sessions"] !== undefined
  }).toBe(true)
  const saved = JSON.parse((await snapshots(page))[0])
  expect(saved["/api/controller/sessions"]).toBeDefined()
  expect(Object.keys(saved).some(path => /artifacts|workspace\/search|credits|chats/.test(path))).toBe(false)

  await page.goto("/settings")
  await page.goto("/settings")
  const otherTab = await context.newPage()
  await otherTab.goto("/")
  await page.getByRole("button", { name: "Sign out", exact: true }).click()
  await expect.poll(async () => (await snapshots(page)).length).toBe(0)
  await expect.poll(async () => (await snapshots(otherTab)).length).toBe(0)
  expect((await context.request.get("/api/controller/sessions")).status()).toBe(401)
  await otherTab.close()

  await page.goto("/login")
  await page.getByLabel("Email", { exact: true }).fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL(/\/\?console=1/)
  await page.goto("/settings")
  const exported = await context.request.get("/settings/export")
  expect(exported.ok()).toBe(true)
  expect(await exported.text()).toContain(email)
  const form = page.locator('form[action="/settings/delete-account"]')
  await form.locator('[name="password"]').fill(password)
  await form.locator('[name="confirm"]').fill("DELETE")
  await form.getByRole("button", { name: "Delete my account" }).click()
  await expect(page).toHaveURL("/")
  await expect.poll(async () => (await snapshots(page)).length).toBe(0)
  expect((await context.request.get("/api/controller/sessions")).status()).toBe(401)
  await page.goto("/login")
  await page.getByLabel("Email", { exact: true }).fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page.locator(".auth-err")).toBeVisible()
})
