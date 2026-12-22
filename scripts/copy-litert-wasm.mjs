// Copies the LiteRT-LM WASM runtime out of node_modules into public/litert-wasm so the
// on-device engine can load it from a plain URL. Output is gitignored (~125 MB); run after
// `npm install` (also wired as the `prepare` script) and before `npm start` in production.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const src = join(root, "node_modules", "@litert-lm", "core", "wasm")
const dest = join(root, "public", "litert-wasm")

if (!existsSync(src)) {
  console.warn("[litert-wasm] @litert-lm/core not installed; skipping")
  process.exit(0)
}
rmSync(dest, { recursive: true, force: true })
mkdirSync(dest, { recursive: true })
cpSync(src, dest, { recursive: true })
console.log(`[litert-wasm] copied to ${dest}`)
