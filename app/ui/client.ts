// Small helpers shared by the client components (the Console overlay).

import { navigate } from "remix/component"
import { consoleCache, CONSOLE_CACHE_PATHS } from "./console/cache.ts"

export interface ApiResult<T> {
  ok: boolean
  status: number
  data: T & { detail?: string }
}

interface ApiOptions {
  onPartial?: (text: string) => void
  method?: string
  body?: unknown
  signal?: AbortSignal
  timeout?: number
}

/** Aborts when any of the signals does. AbortSignal.any is missing in older browsers (Safari before 17.4), so fall back to a manual link. */
function anySignal(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === "function") return AbortSignal.any(signals)
  const controller = new AbortController()
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason)
      break
    }
    signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true, signal: controller.signal })
  }
  return controller.signal
}

/** JSON request with a timeout. Never throws on a bad status or a non-JSON body; throws only on network failure or abort. */
// Reports each partial reply and returns the last line, which is the result.
async function readLines(res: Response, onPartial?: (text: string) => void) {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let last: { partial?: unknown } = {}
  for (;;) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      last = JSON.parse(line)
      if (typeof last.partial === "string") onPartial?.(last.partial)
    }
    if (done) return last
  }
}

export async function api<T = Record<string, never>>(path: string, options: ApiOptions = {}): Promise<ApiResult<T>> {
  const { body, signal, timeout = 15_000, onPartial } = options
  const method = options.method ?? (body === undefined ? "GET" : "POST")
  const mutation = method.toUpperCase() !== "GET" && path.startsWith("/api/controller/")
  if (mutation) consoleCache.invalidate()
  const stamp = consoleCache.ticket()
  try {
  const res = await fetch(path, {
    method: options.method ?? (body === undefined ? "GET" : "POST"),
    // FormData (file uploads) must go out untouched so the browser can set the multipart boundary itself.
    headers: body === undefined || body instanceof FormData ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    cache: "no-store",
    signal: anySignal(signal ? [signal, AbortSignal.timeout(timeout)] : [AbortSignal.timeout(timeout)]),
  })
  const streamed = res.headers.get("Content-Type")?.startsWith("application/x-ndjson")
  const data = streamed ? await readLines(res, onPartial) : await res.json().catch(() => ({}))
  if (!consoleCache.sameIdentity(stamp)) return { ok: false, status: 409, data: { detail: "Your session changed. Reopen the Console." } as T & { detail?: string } }
  if (mutation) consoleCache.invalidate()
  if (res.ok && !mutation && (CONSOLE_CACHE_PATHS.some((endpoint) => endpoint === path) || ["/api/controller/workspace/search", "/api/controller/artifacts"].includes(path.split("?")[0])) && (!stamp.scope || res.headers.get("X-Console-Cache-Scope") !== stamp.scope)) {
    resetConsoleCache(true)
    return { ok: false, status: 409, data: { detail: "Your session changed. Reopen the Console." } as T & { detail?: string } }
  }
  if (res.status === 401 || (res.status === 403 && (data as { code?: unknown }).code === "EMAIL_UNVERIFIED")) resetConsoleCache(true)
  else if (res.ok && !signal?.aborted && !mutation) consoleCache.write(path, data, stamp)
  // An unverified account belongs on /verify, which keeps polling and lets them in the moment
  // the emailed link is clicked — in any browser, not just this one.
  if (res.status === 403 && (data as { code?: unknown }).code === "EMAIL_UNVERIFIED") {
    void navigate("/verify").catch(() => window.location.assign("/verify"))
  }
  return { ok: res.ok, status: res.status, data }
  } finally {
    // A timeout does not prove that a server-side mutation failed.
    if (mutation && consoleCache.sameIdentity(stamp)) consoleCache.invalidate()
  }
}

/** The message to show for a failed response. */
export function reason(result: ApiResult<unknown>, fallback: string): string {
  if (result.status === 401) return "Please log in to use the Console."
  return typeof result.data.detail === "string" ? result.data.detail : fallback
}

export const store = {
  load<T>(key: string): T[] {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? "[]")
      return Array.isArray(value) ? value : []
    } catch {
      return []
    }
  },
  save<T>(key: string, items: T[], max: number) {
    try {
      localStorage.setItem(key, JSON.stringify(items.slice(-max)))
    } catch {}
  },
}

export const CONSOLE_CACHE_RESET = "controller:console-cache-reset"
const CACHE_LOGOUT_KEY = "controller_console_logout_v1"
let guardsInstalled = false

function resetConsoleCache(broadcast = false) {
  consoleCache.clear()
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(CONSOLE_CACHE_RESET))
  if (broadcast) {
    try { localStorage.setItem(CACHE_LOGOUT_KEY, String(Date.now()) + Math.random()) } catch {}
  }
}

/** Install once per document, including pages where the Console starts closed. */
export function installConsoleCacheGuards() {
  if (guardsInstalled || typeof document === "undefined") return
  guardsInstalled = true
  window.addEventListener("storage", (event) => {
    if (event.key === CACHE_LOGOUT_KEY) resetConsoleCache()
  })
  document.addEventListener("submit", (event) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement) || form.method.toLowerCase() !== "post") return
    const path = new URL(form.action, location.href).pathname
    if (path === "/logout" || path === "/settings/delete-account") resetConsoleCache(true)
    else if (path.startsWith("/settings/") || path === "/plan") consoleCache.invalidate()
  }, true)
  window.addEventListener("pageshow", (event) => {
    // A restored page must obtain fresh identity before rendering private snapshots again.
    if (event.persisted) resetConsoleCache()
  })
}
