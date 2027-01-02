// Learns reusable automations from successful runs. After a run completes, one small model
// call distills the executed tool calls into a blueprint (a dag_blueprints row), so a future
// similar request can take the deterministic blueprint route instead of paying for the planner.
// Fire-and-forget from runner.ts — learning must never break or delay a finished run.
import { modalGenerateJson, modalLlmEnabled } from "./modal-llm.ts"
import { isDagToolName, validateBlueprint, type DagBlueprint } from "./dag.ts"
import { createBlueprint, listBlueprints, pickBlueprint } from "./dag-store.ts"
import { debitCredits } from "./credits.ts"
import { PREMIUM_TOOLS } from "./agent-tools.ts"
import { PARALLEL_SAFE_TOOLS } from "./tool-rules.ts"

// Only tools that cannot change anything outside the run's own reads are learnable: a blueprint
// fires later WITHOUT a model in the loop and approvals are off, so anything that can send,
// delete, pay or exfiltrate (discord writes, http_request, composio_execute, sandbox_exec,
// artifact) stays out. This list is the only gate.
const LEARNABLE_TOOLS = new Set<string>([
  ...PARALLEL_SAFE_TOOLS, // discord reads + sandbox_web_search
  "sandbox_research",
  "sandbox_browse",
  "composio_search_tools",
])

const MAX_CALLS = 8 // longer runs are too run-specific to distill into a blueprint
const MAX_ACTIVE_KEYS = 40 // catalog hygiene: stop learning once the library is full
const MAX_INPUTS = 5
const MAX_NODES = MAX_CALLS
const LEARN_COST_CENTS = 2

interface LearnedCall {
  tool: string
  arguments: Record<string, unknown>
  ok: boolean
}

export interface LearnRunInput {
  userId: string
  runId?: string
  prompt: string
  answer?: string
  messages: readonly { role: string; content: string }[]
  credits?: { userId: string; plan: string }
}

const SLOT_RE = /\{\{\s*([a-zA-Z0-9_.[\]]+)\s*\}\}/g

// Rebuilds the run's executed tool calls from its persisted message history. Returns null when
// the history can't be trusted for learning: a delegate turn (helper internals aren't in the
// parent messages, so the call list would be a lie), an assistant message that no longer parses
// (compaction clipped it), or any call that isn't a learnable read-only tool or didn't succeed.
export function extractLearnedCalls(
  messages: readonly { role: string; content: string }[],
): LearnedCall[] | null {
  const calls: LearnedCall[] = []
  // tool-result messages pair with calls by tool name, FIFO — update_todos pseudo-calls never
  // enter `calls`, so their "(ok)" results simply find no pending entry and are ignored.
  const pending = new Map<string, LearnedCall[]>()
  for (const m of messages) {
    if (m.role === "assistant") {
      const trimmed = m.content.trimStart()
      if (!trimmed.startsWith("{")) continue
      let envelope: { type?: unknown; call?: unknown; calls?: unknown }
      try {
        envelope = JSON.parse(m.content) as typeof envelope
      } catch {
        return null // clipped by compaction or otherwise unparseable — don't guess
      }
      const rawCalls =
        envelope?.type === "tool" && envelope.call ? [envelope.call]
        : envelope?.type === "tools" && Array.isArray(envelope.calls) ? envelope.calls
        : []
      for (const raw of rawCalls as { tool?: unknown; arguments?: unknown }[]) {
        const tool = typeof raw?.tool === "string" ? raw.tool : ""
        if (tool === "delegate" || tool === "agent_subagent") return null
        if (tool === "update_todos") continue
        if (!isDagToolName(tool) || !LEARNABLE_TOOLS.has(tool)) return null
        const call: LearnedCall = {
          tool,
          arguments:
            raw.arguments && typeof raw.arguments === "object" && !Array.isArray(raw.arguments)
              ? (raw.arguments as Record<string, unknown>)
              : {},
          ok: false,
        }
        calls.push(call)
        const queue = pending.get(tool) ?? []
        queue.push(call)
        pending.set(tool, queue)
      }
    } else if (m.role === "tool") {
      const match = /^([A-Za-z_][A-Za-z0-9_]*) \((ok|failed)\)/.exec(m.content.trimStart())
      if (!match) continue
      const call = pending.get(match[1])?.shift()
      if (call) call.ok = match[2] === "ok"
    }
  }
  if (!calls.length || calls.length > MAX_CALLS) return null
  if (calls.some((c) => !c.ok)) return null
  return calls
}

const SYSTEM = `You convert one successful agent run into a reusable automation blueprint.
Reply with ONLY one JSON object — no prose, no markdown fences.

Blueprint shape:
{"key":"kebab-slug","name":"short name","description":"one sentence","triggers":["phrase one","phrase two"],"inputs":{"topic":{"type":"string","required":true,"description":"what varies"}},"nodes":[{"id":"n1","tool":"TOOL_NAME","args":{...},"needs":[],"label":"short label"}],"output":{"node":"n2"}}

Rules:
- nodes replay the same tools in the same order. ids are n1, n2, ...; each node's "needs" lists the previous node's id (the first node needs nothing).
- Allowed tools only: ${[...LEARNABLE_TOOLS].join(", ")}.
- In args, replace values that should vary per request with {{input.name}} and declare each in "inputs" (at most ${MAX_INPUTS}, prefer fewer — 0 or 1 is ideal). Input names are lowercase words describing the value (city, package, url, limit, channel, topic).
- Everything else in args stays literal, exactly as executed.
- triggers: 2-4 short lowercase phrases a user would type verbatim when asking for this again.
- "output" references the last node's id.
- If the run is a one-off, too specific to reuse, or cannot be expressed with the allowed tools, reply {"skip":true,"reason":"..."} instead.`

function synthPrompt(input: LearnRunInput, calls: LearnedCall[]): string {
  const lines = calls.map(
    (c, i) => `${i + 1}. ${c.tool} ${JSON.stringify(c.arguments).slice(0, 800)}`,
  )
  return [
    `Request: ${JSON.stringify(input.prompt.slice(0, 1000))}`,
    "",
    "Tools the run executed (all succeeded):",
    ...lines,
    "",
    `Final answer: ${JSON.stringify((input.answer ?? "").slice(0, 400))}`,
    "",
    "Emit the blueprint JSON now.",
  ].join("\n")
}

// Post-model safety pass: the model's JSON is a suggestion, not a contract. Everything is
// re-checked against the learnable whitelist and the slot grammar before a row is written.
export function sanitizeLearnedBlueprint(raw: unknown): { key: string; definition: DagBlueprint } | null {
  if (typeof raw !== "object" || raw === null) return null
  const r = raw as Record<string, unknown>
  if (r.skip === true) return null
  const keyRaw = typeof r.key === "string" ? r.key : ""
  const key = keyRaw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
  if (!/^[a-z]/.test(key)) return null

  const nodes = Array.isArray(r.nodes) ? r.nodes : []
  if (!nodes.length || nodes.length > MAX_NODES) return null
  for (const n of nodes as { id?: unknown; tool?: unknown }[]) {
    if (typeof n?.tool !== "string" || !LEARNABLE_TOOLS.has(n.tool)) return null
  }
  const inputs = (r.inputs ?? {}) as Record<string, unknown>
  if (typeof inputs !== "object" || inputs === null || Object.keys(inputs).length > MAX_INPUTS) return null
  const triggers = (Array.isArray(r.triggers) ? r.triggers : [])
    .filter((t): t is string => typeof t === "string" && t.trim().length >= 3 && t.length <= 120)
    .slice(0, 6)

  const candidate = {
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 120) : key,
    description: typeof r.description === "string" ? r.description.slice(0, 2000) : undefined,
    triggers: triggers.length ? triggers : undefined,
    inputs: Object.keys(inputs).length ? inputs : undefined,
    nodes,
    output: r.output,
  }
  const checked = validateBlueprint(candidate)
  if (!checked.ok) return null
  const def = checked.blueprint

  // Slots may only reference declared inputs or earlier node outputs — a dangling {{...}} would
  // silently render as an empty string at run time.
  const declared = new Set(Object.keys(def.inputs ?? {}))
  const seen = new Set<string>()
  const slotOk = (text: string): boolean => {
    for (const m of text.matchAll(SLOT_RE)) {
      const parts = m[1].split(".")
      const head = parts[0]
      if (head === "input") {
        // Input names are flat identifiers — {{input.topic}} yes, {{input.a.b}} no.
        if (parts.length !== 2 || !declared.has(parts[1])) return false
      } else if (head === "item" || head === "index") {
        return false // learned blueprints never use foreach
      } else if (!seen.has(head)) {
        return false // must be an earlier node's output
      }
    }
    return true
  }
  for (const node of def.nodes) {
    if (!slotOk(JSON.stringify(node.args ?? {}))) return null
    seen.add(String(node.id))
  }
  if (def.output?.template && !slotOk(def.output.template)) return null
  return { key, definition: def }
}

export async function learnBlueprintFromRun(input: LearnRunInput): Promise<void> {
  try {
    if (process.env.AUTO_BLUEPRINTS === "0" || !modalLlmEnabled()) return
    if (!input.prompt?.trim()) return
    const calls = extractLearnedCalls(input.messages)
    if (!calls) return

    // Free accounts never get premium tools — don't teach them blueprints that need them.
    const fullAccess = input.credits?.plan === "trial" || input.credits?.plan === "operator"
    if (!fullAccess && calls.some((c) => PREMIUM_TOOLS.has(c.tool))) return

    const rows = await listBlueprints(input.userId)
    const activeKeys = new Set(rows.filter((r) => r.status === "active").map((r) => r.key))
    if (activeKeys.size >= MAX_ACTIVE_KEYS) return

    if (input.credits) {
      const debit = await debitCredits(input.credits.userId, input.credits.plan, LEARN_COST_CENTS, "model_blueprint", input.runId)
      if (!debit.ok) return
    }

    const raw = await modalGenerateJson<unknown>(synthPrompt(input, calls), SYSTEM, { think: false })
    const learned = sanitizeLearnedBlueprint(raw)
    if (!learned || activeKeys.has(learned.key) || (await pickBlueprint(input.userId, learned.key))) return
    await createBlueprint(input.userId, learned.key, learned.definition, 100)
    console.log(`[blueprint] learned "${learned.key}" (${learned.definition.nodes.length} nodes) for user ${input.userId}`)
  } catch (error) {
    console.error("blueprint learning failed:", error)
  }
}
