// Shared types, constants and pure helpers for the Console. Split out of console.tsx so
// feature modules (views, runs, sessions…) can import them without pulling in the component.

export const LABELS: Record<string, string> = {
  processing: "Running",
  running: "Running",
  awaiting_approval: "Approval required",
  cancelled: "Cancelled",
  completed: "Completed",
  failed: "Failed",
  stalled: "No response",
  unknown: "Expired",
}
// "stalled" and "unknown" are set by the Console itself: a request that stays unfinished for over a day,
// or one the server no longer has a record of.
export const FINAL = new Set(["cancelled", "completed", "failed", "unknown", "stalled"])

export const STORE_KEY = "console_history_v2"
export const CHAT_KEY = "console_chat_v1"
// Which saved session the chat on this device belongs to, and whose it is.
export const CHAT_ID_KEY = "console_chat_id_v1"
export const CHAT_OWNER_KEY = "console_chat_owner_v1"
export const CONSENT_KEY = "console_cookie_consent_v1"
// How many Search messages a signed-out visitor gets. The server enforces it (lib/guest.ts); this only words the UI.
export const GUEST_FREE = 5
export const TOOLS_KEY = "console_tools_off_v1"
// Removed with the Teammates feature; dropped from storage on load so nothing stale lingers.
export const LEGACY_KEYS = ["console_mode_v1", "console_mate_chat_v1", "console_teammate_v1"]
export const MAX_CHAT_ITEMS = 200
export const MAX_ITEMS = 50
export const POLL_MS = 1500
export const SLOW_POLL_MS = 10_000
export const SESSION_RETRY_MS = 30_000
export const GIVE_UP_MS = 26 * 60 * 60 * 1000
export const SLOW_API_MS = 45_000
// With a healthy event stream the status endpoint is only a safety net, so ask it rarely.
export const STREAM_SAFETY_POLL_MS = 30_000
export const STREAM_RETRY_MS = 5_000

export interface RunStep {
  tool: string
  label: string
  index: number
  state: "done" | "active" | "failed" | "waiting"
  at?: number
  ms?: number
}

export interface RunOutput {
  id: string
  name: string
  size: number
}

export interface OpItem {
  chatId?: string
  id: string
  prompt: string
  ts: number
  status: string
  note: string
  approval?: { approval_token: string; label?: string; tool?: string }
  approvalPending?: boolean
  // Live progress from the event stream: what the run is doing right now, and how many steps have finished.
  // Never saved; it is only meaningful while the page is open.
  live?: string
  stepsDone?: number
  runSteps?: RunStep[]
  outputs?: RunOutput[]
  // Which conversation started this run, so it can be shown under that conversation.
  from?: "chat"
  // Search has already put this run's answer into the conversation.
  told?: boolean
}

export const mergeRunStep = (steps: RunStep[] | undefined, next: RunStep): RunStep[] => {
  const list = [...(steps ?? [])]
  const i = list.findIndex((s) => s.index === next.index)
  if (i >= 0) list[i] = { ...list[i], ...next }
  else list.push(next)
  return list.sort((a, b) => a.index - b.index)
}

export type ToolId = "browser" | "web_search" | "research" | "code" | "subagents"
export const TOOL_ITEMS: { id: ToolId; label: string; trialOnly: boolean; icon: string[] }[] = [
  { id: "browser", label: "Browser", trialOnly: true, icon: ["M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z", "M3 9.5h18", "M6.5 7.25h.01", "M9 7.25h.01"] },
  { id: "web_search", label: "Web search", trialOnly: false, icon: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M3 12h18", "M12 3c2.6 2.4 4 5.5 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.5-4-9s1.4-6.6 4-9z"] },
  { id: "research", label: "Deep research", trialOnly: true, icon: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M15.8 8.2l-1.9 5.7-5.7 1.9 1.9-5.7z"] },
  { id: "code", label: "Code", trialOnly: false, icon: ["M8 8l-4 4 4 4", "M16 8l4 4-4 4", "M13.5 6l-3 12"] },
  { id: "subagents", label: "Subagents", trialOnly: true, icon: ["M12 12v7", "M6 7v2a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7", "M6 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z", "M18 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z", "M12 17.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"] },
]

export interface ConnectorItem {
  slug: string
  name: string
  connected: boolean
  common: boolean
  noAuth: boolean
  available: boolean
}
export interface RunSession {
  id: string
  prompt: string
  title?: string
  status: string
  kind: string
  ts: number
}
export interface Attachment {
  id: string
  name: string
  size: number
}
export const MAX_ATTACH = 5
export const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${Math.round(n / (1024 * 1024))} MB`
export const TOOL_IDS = new Set<string>(TOOL_ITEMS.map((t) => t.id))

export interface ChatMsg {
  role: "user" | "assistant"
  text: string
  started?: boolean
  ts?: number
  runId?: string
  answerFor?: string
}

export interface DiscordStatus {
  connected: boolean
  configured: boolean
  guild?: { id: string; name: string } | null
  invite_url?: string | null
}

export interface PreviewData {
  complete?: boolean
  incomplete?: boolean
  question?: string
  summary?: string
  agent_plan?: Record<string, unknown>
  scheduled?: ScheduleItem
  estimate_cents?: number
}

export interface CreditInfo {
  weekCents: number
  monthCents: number
  weeklyGrantCents: number
  monthlyGrantCents: number
  debits: { delta_cents: number; reason: string; created_at: string | Date }[]
}

export const DEBIT_LABELS: Record<string, string> = {
  model_plan: "Plan",
  model_turn: "Model step",
  model_critic: "Review",
  model_chat: "Chat",
  sandbox_exec: "Computer time",
  sandbox_browse: "Browser",
  sandbox_research: "Deep research",
  web_search_parallel: "Web search",
  web_search_exa: "Web search",
  http_request: "Web request",
  composio_write: "App change",
}
export const centsMoney = (cents: number) => `$${(Math.max(0, cents) / 100).toFixed(2)}`

export interface ScheduleItem {
  id: string
  prompt: string
  kind: string
  run_at: string
  weekday: number | null
  tz: string
  next_run_at: string
  last_run_at?: string | null
}

export const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

export const scheduleWhen = (s: { kind: string; run_at: string; weekday: number | null }) =>
  `${s.kind === "weekly" && s.weekday !== null ? `Every ${DAY_LABELS[s.weekday]}` : "Every day"} at ${s.run_at}`

// Poll fast while a request is fresh, then back off. A long-running request does not need a call every 1.5s.
export const pollDelay = (item: OpItem, now: number) => {
  const age = now - item.ts
  return age < 30_000 ? 0 : age < 5 * 60_000 ? 5000 : SLOW_POLL_MS
}

export const stamp = (ts: number) => {
  const date = new Date(ts)
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  return date.toDateString() === new Date().toDateString()
    ? time
    : date.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + time
}

// Sidebar views. "home" is the conversation; the rest are full pages in the main area.
// To add a view (e.g. "computer"): extend this union, add a nav button in the sidebar,
// a branch in the cx-body switch at the bottom, and a goView() call site.
export type View = "home" | "automations" | "artifacts" | "plugins"
// The main screen works in one of two modes: Search (conversations + light tasks) or Computer
// (sandboxed compute tasks). Persisted so it survives reloads, like the old Teammates mode did.
export type Mode = "search" | "computer"
export const MODE_KEY = "console_mode_v2"
export const MODE_HINT_KEY = "console_mode_hint_v1"
export type Popup = "" | "menu" | "usage"

export const SIDE_KEY = "console_side_v1"
export const SESSIONS_SHOWN = 6

export const IDEAS_ASK = [
  "What can you do?",
  "Summarise today's top tech news",
  "Tell me what you can do for me",
  "Help me plan a product launch",
  "Draft a polite follow-up email",
  "Compare two ways to cache an API",
]
export const IDEAS_TASK = [
  "Research a topic and summarise it",
  "Analyse a CSV I attach",
  "Run a Python script in the sandbox",
  "every day at 9am: summarise tech news",
]
export const IDEAS_DISCORD = ["List the channels in my server", "Create a text channel called news"]

export const connectorBlurb = (item: ConnectorItem) =>
  item.connected
    ? "Connected. Controller can use it in your tasks."
    : item.noAuth
      ? "Works without signing in. Controller can use it in any task."
      : item.available
        ? "Connect it so Controller can read and act in this app for you."
        : "Available on the Trial plan, or request it."

/** Who is looking, as the server knows it. The home page passes it so the Console is already open and correct on the first paint. */
export interface ConsoleViewer {
  guest: boolean
  id?: string
  name?: string
  plan?: string
  guestLeft?: number
}

export const GUEST_IDEAS = ["What can Controller do?", "What is Computer?", "What does the Trial include?", "Is my data safe?"]
