// Test-only entrypoint. No production test hooks, credentials or outbound email.
import { createServer } from "node:http"
import { readFile, writeFile, appendFile } from "node:fs/promises"
import ts from "typescript"

const database = new URL(process.env.E2E_DATABASE_URL ?? "http://invalid")
if (!["localhost", "127.0.0.1"].includes(database.hostname) || database.pathname !== "/controller_e2e") {
  throw new Error("E2E requires the dedicated local controller_e2e database")
}
process.env.DATABASE_URL = database.toString()
await writeFile(".e2e-mails.jsonl", "")
const originalFetch = globalThis.fetch
// The real auth code generates and verifies the token. Only email transport is replaced.
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname === "smtp.maileroo.com") {
    await appendFile(".e2e-mails.jsonl", JSON.stringify(JSON.parse(String(init?.body))) + "\n")
    return Response.json({ success: true, data: { message_id: "test" } })
  }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("External service disabled in E2E: " + url.hostname)
  return originalFetch(input, init)
}
const { initDb } = await import("../app/lib/db.ts")
await initDb()
// Small browser harness for the actual cache modules, without mocks for IndexedDB.
createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://127.0.0.1:5174").pathname
  if (path === "/") { res.setHeader("Content-Type", "text/html"); res.end("<!doctype html><title>Cache journey harness</title>"); return }
  const files: Record<string, string> = {
    "/cache.ts": "app/ui/console/cache.ts",
    "/indexed-db.ts": "app/ui/console/indexed-db.ts",
    "/shared.ts": "app/ui/console/shared.ts",
  }
  if (!files[path]) { res.writeHead(404).end(); return }
  try {
    const source = await readFile(files[path], "utf8")
    const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
    res.setHeader("Content-Type", "text/javascript")
    res.end(output)
  } catch (error) { console.error("[e2e harness] Could not serve " + path, error); res.writeHead(500).end() }
}).listen(5174, "127.0.0.1")
await import("../server.ts")
