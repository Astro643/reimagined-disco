import { TOOL_NAMES, type AgentToolName } from "./agent-tools.ts"

// A blueprint is a pre-authored, versioned DAG of tool calls. The runtime model never generates
// structure: it only picks a blueprint (by key) and fills `inputs`. Nodes are dispatched through
// executeAgentTool, so every existing rule (plan scope, approvals, credit charges, output clips)
// applies unchanged.
//
//   {
//     "name": "Morning brief",
//     "inputs": { "channel": "string" },
//     "nodes": [
//       { "id": "search", "tool": "sandbox_web_search",
//         "args": { "query": "top news {{input.topic}}" } },
//       { "id": "post", "tool": "composio_execute", "needs": ["search"],
//         "if": "search.ok",
//         "args": { "tool_slug": "SLACK_SEND_MESSAGE",
//                   "arguments": { "channel": "{{input.channel}}", "text": "{{search.output}}" } } }
//     ],
//     "output": { "template": "Posted to {{input.channel}}" }
//   }
//
// Slot syntax `{{path}}` resolves against inputs and completed node results:
//   {{input.name}}        declared input
//   {{nodeId}}            the node's output text
//   {{nodeId.ok}}         boolean success flag
//   {{nodeId.output}}     same as {{nodeId}}
//   {{nodeId.json}}       output parsed as JSON (object/array) — keeps structured values in args
//   {{item}} / {{item.field}} / {{index}}   inside a `foreach` node

export interface DagInputSpec {
  type?: "string" | "number" | "boolean" | "json"
  required?: boolean
  default?: unknown
}

export interface DagRetry {
  attempts?: number // total tries including the first, 1-5, default 1
  backoff_ms?: number // base delay, doubled each retry, default 500, capped 10s
}

export interface DagNode {
  id: string
  tool: AgentToolName
  args?: Record<string, unknown>
  label?: string
  needs?: string[] // node ids that must finish first; absent = no deps (parallel with other roots)
  if?: string // condition over refs; false => node skipped
  foreach?: string // slot path resolving to an array; node runs once per element (max 25)
  retry?: DagRetry
}

export interface DagBlueprint {
  name: string
  description?: string
  triggers?: string[] // match hints for the future router; informational for now
  inputs?: Record<string, DagInputSpec>
  nodes: DagNode[]
  output?: { template?: string; node?: string }
}

export interface DagBlueprintRow {
  id: string
  user_id: string
  key: string
  version: number
  status: "active" | "retired"
  weight: number
  definition: DagBlueprint
  created_at: string
}

export interface DagRunNodeState {
  node_id: string
  status: "pending" | "running" | "ok" | "failed" | "skipped"
  attempts: number
  output?: string
  error?: string
  started_at?: string
  finished_at?: string
}

export interface DagRunRow {
  id: string
  user_id: string
  blueprint_id: string
  blueprint_key: string
  blueprint_version: number
  inputs: Record<string, unknown>
  status: "processing" | "completed" | "failed" | "cancelled"
  result?: { output?: string; nodes?: Record<string, { ok: boolean; output?: string; skipped?: boolean; attempts?: number }> }
  error?: string
  cancel_requested?: boolean
  created_at: string
  updated_at: string
}

const MAX_NODES = 50
const MAX_FOREACH = 25
const MAX_INPUTS = 20
const SLOT_RE = /\{\{\s*([a-zA-Z0-9_.\[\]]+)\s*\}\}/g
const TOOL_SET = new Set<string>(TOOL_NAMES)

export function isDagToolName(tool: string): tool is AgentToolName {
  return TOOL_SET.has(tool)
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function validateBlueprint(raw: unknown): { ok: true; blueprint: DagBlueprint } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "blueprint must be an object" }
  const b = raw as Record<string, unknown>
  if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 120)
    return { ok: false, error: "name is required (max 120 chars)" }
  if (b.description !== undefined && (typeof b.description !== "string" || b.description.length > 2000))
    return { ok: false, error: "description must be a string (max 2000 chars)" }
  if (b.triggers !== undefined && (!Array.isArray(b.triggers) || b.triggers.some((t) => typeof t !== "string" || t.length > 200)))
    return { ok: false, error: "triggers must be an array of strings" }
  if (!Array.isArray(b.nodes) || b.nodes.length === 0)
    return { ok: false, error: "nodes must be a non-empty array" }
  if (b.nodes.length > MAX_NODES) return { ok: false, error: `at most ${MAX_NODES} nodes` }

  const inputs = (b.inputs ?? {}) as Record<string, unknown>
  if (typeof inputs !== "object" || inputs === null || Array.isArray(inputs))
    return { ok: false, error: "inputs must be an object" }
  if (Object.keys(inputs).length > MAX_INPUTS) return { ok: false, error: `at most ${MAX_INPUTS} inputs` }
  for (const [name, spec] of Object.entries(inputs)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) return { ok: false, error: `bad input name "${name}"` }
    const s = spec as Record<string, unknown>
    if (typeof s !== "object" || s === null) return { ok: false, error: `input "${name}" must be an object` }
    if (s.type !== undefined && !["string", "number", "boolean", "json"].includes(String(s.type)))
      return { ok: false, error: `input "${name}" has unknown type` }
  }

  const ids = new Set<string>()
  const nodes: DagNode[] = []
  for (const raw of b.nodes as unknown[]) {
    if (typeof raw !== "object" || raw === null) return { ok: false, error: "each node must be an object" }
    const n = raw as Record<string, unknown>
    if (typeof n.id !== "string" || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(n.id))
      return { ok: false, error: "each node needs an id (letters, digits, _; no spaces)" }
    if (ids.has(n.id)) return { ok: false, error: `duplicate node id "${n.id}"` }
    ids.add(n.id)
    if (typeof n.tool !== "string" || !isDagToolName(n.tool))
      return { ok: false, error: `node "${n.id}": unknown tool "${String(n.tool)}"` }
    if (n.args !== undefined && (typeof n.args !== "object" || n.args === null || Array.isArray(n.args)))
      return { ok: false, error: `node "${n.id}": args must be an object` }
    if (n.needs !== undefined && (!Array.isArray(n.needs) || n.needs.some((d) => typeof d !== "string")))
      return { ok: false, error: `node "${n.id}": needs must be an array of node ids` }
    if (n.if !== undefined) {
      if (typeof n.if !== "string") return { ok: false, error: `node "${n.id}": if must be a string` }
      const bad = checkConditionSyntax(n.if)
      if (bad) return { ok: false, error: `node "${n.id}": ${bad}` }
    }
    if (n.foreach !== undefined && (typeof n.foreach !== "string" || !n.foreach.trim()))
      return { ok: false, error: `node "${n.id}": foreach must be a slot path string` }
    if (n.retry !== undefined) {
      const r = n.retry as Record<string, unknown>
      if (typeof r !== "object" || r === null) return { ok: false, error: `node "${n.id}": retry must be an object` }
      const attempts = Number(r.attempts ?? 1)
      if (!Number.isInteger(attempts) || attempts < 1 || attempts > 5)
        return { ok: false, error: `node "${n.id}": retry.attempts must be 1-5` }
      const backoff = Number(r.backoff_ms ?? 500)
      if (!Number.isFinite(backoff) || backoff < 0 || backoff > 30_000)
        return { ok: false, error: `node "${n.id}": retry.backoff_ms must be 0-30000` }
    }
    if (n.label !== undefined && typeof n.label !== "string") return { ok: false, error: `node "${n.id}": label must be a string` }
    nodes.push(n as unknown as DagNode)
  }

  // needs must reference existing nodes; no self-deps; acyclic via topo sort below.
  for (const node of nodes) {
    for (const dep of node.needs ?? []) {
      if (dep === node.id) return { ok: false, error: `node "${node.id}" cannot depend on itself` }
      if (!ids.has(dep)) return { ok: false, error: `node "${node.id}" needs unknown node "${dep}"` }
    }
  }
  const scheduled = topoLevels(nodes).reduce((sum, level) => sum + level.length, 0)
  if (scheduled !== nodes.length) return { ok: false, error: "the graph has a cycle or unreachable dependency" }

  const out = b.output as Record<string, unknown> | undefined
  if (out !== undefined) {
    if (typeof out !== "object" || out === null) return { ok: false, error: "output must be an object" }
    if (out.template !== undefined && typeof out.template !== "string")
      return { ok: false, error: "output.template must be a string" }
    if (out.node !== undefined && (typeof out.node !== "string" || !ids.has(out.node)))
      return { ok: false, error: "output.node must reference a node id" }
  }

  return { ok: true, blueprint: { ...(b as unknown as DagBlueprint), inputs: inputs as Record<string, DagInputSpec>, nodes } }
}

// Kahn's algorithm grouped into levels: nodes in one level have all deps in earlier levels
// and may run in parallel.
export function topoLevels(nodes: DagNode[]): DagNode[][] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const remaining = new Map<string, number>()
  const dependents = new Map<string, string[]>()
  for (const n of nodes) {
    remaining.set(n.id, (n.needs ?? []).length)
    for (const dep of n.needs ?? []) {
      dependents.set(dep, [...(dependents.get(dep) ?? []), n.id])
    }
  }
  const levels: DagNode[][] = []
  let frontier = nodes.filter((n) => remaining.get(n.id) === 0)
  while (frontier.length) {
    levels.push(frontier)
    const next: DagNode[] = []
    for (const n of frontier) {
      for (const child of dependents.get(n.id) ?? []) {
        const left = (remaining.get(child) ?? 0) - 1
        remaining.set(child, left)
        if (left === 0) next.push(byId.get(child)!)
      }
    }
    frontier = next
  }
  return levels
}

// ---------------------------------------------------------------------------
// Slot resolution
// ---------------------------------------------------------------------------

export interface SlotScope {
  inputs: Record<string, unknown>
  // nodeId -> { ok, output (text), json (parsed output or undefined), skipped }
  nodes: Map<string, { ok: boolean; output: string; json?: unknown; skipped?: boolean }>
  item?: unknown
  index?: number
}

function tryJson(text: string): unknown {
  const t = text.trim()
  if (!t || !["{", "[", '"', "t", "f", "n"].includes(t[0])) return undefined
  try {
    return JSON.parse(t)
  } catch {
    return undefined
  }
}

function lookupPath(path: string, scope: SlotScope): { found: boolean; value: unknown } {
  const parts = path.split(".")
  const head = parts[0]
  if (head === "input") {
    const name = parts.slice(1).join(".")
    return name in scope.inputs ? { found: true, value: scope.inputs[name] } : { found: false, value: undefined }
  }
  if (head === "item") {
    if (scope.item === undefined) return { found: false, value: undefined }
    if (parts.length === 1) return { found: true, value: scope.item }
    return dig(scope.item, parts.slice(1).join("."))
  }
  if (head === "index") return { found: true, value: scope.index ?? 0 }
  // nodeId[.ok|.output|.json][.path...]
  const node = scope.nodes.get(head)
  if (!node) return { found: false, value: undefined }
  if (parts.length === 1) return { found: true, value: node.output }
  const field = parts[1]
  if (field === "ok") return { found: true, value: node.ok }
  if (field === "output") {
    return parts.length === 2 ? { found: true, value: node.output } : digText(node.output, parts.slice(2).join("."))
  }
  if (field === "json") {
    if (parts.length === 2) return { found: true, value: node.json }
    return node.json === undefined ? { found: false, value: undefined } : dig(node.json, parts.slice(2).join("."))
  }
  return { found: false, value: undefined }
}

function dig(root: unknown, path: string): { found: boolean; value: unknown } {
  let cur = root
  for (const key of path.split(".")) {
    if (cur === null || cur === undefined) return { found: false, value: undefined }
    if (Array.isArray(cur)) {
      const i = Number(key)
      if (!Number.isInteger(i)) return { found: false, value: undefined }
      cur = cur[i]
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[key]
    } else return { found: false, value: undefined }
  }
  return { found: true, value: cur }
}

function digText(text: string, path: string) {
  const parsed = tryJson(text)
  if (parsed === undefined) return { found: false, value: undefined }
  return dig(parsed, path)
}

function stringifySlot(value: unknown): string {
  if (value === undefined || value === null) return ""
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

// Resolve one slot path to a value. Missing paths resolve to "" in strings and undefined in objects.
export function resolveSlot(path: string, scope: SlotScope): { found: boolean; value: unknown } {
  return lookupPath(path.trim(), scope)
}

// Deep-resolve templated strings inside args. A string that is exactly one slot keeps its native
// type (so `{{node.json}}` can supply an object); embedded slots stringify.
export function resolveArgs(args: unknown, scope: SlotScope): unknown {
  if (typeof args === "string") {
    const exact = args.match(/^\s*\{\{\s*([a-zA-Z0-9_.\[\]]+)\s*\}\}\s*$/)
    if (exact) {
      const hit = lookupPath(exact[1], scope)
      return hit.found ? hit.value : ""
    }
    return args.replace(SLOT_RE, (_m, path: string) => stringifySlot(lookupPath(path, scope).value))
  }
  if (Array.isArray(args)) return args.map((v) => resolveArgs(v, scope))
  if (typeof args === "object" && args !== null) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(args as Record<string, unknown>)) out[k] = resolveArgs(v, scope)
    return out
  }
  return args
}

export function renderTemplate(template: string, scope: SlotScope): string {
  return template.replace(SLOT_RE, (_m, path: string) => stringifySlot(lookupPath(path, scope).value))
}

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------

// Grammar (recursive descent, && binds tighter than ||, parens allowed):
//   or    := and ("||" and)*
//   and   := unary ("&&" unary)*
//   unary := "(" or ")" | clause
//   clause := ref | ref == literal | ref != literal | ref contains literal
//           | ref not contains literal | ref exists
//   ref := input.name | nodeId | nodeId.ok | nodeId.output | nodeId.json[.path] | item[.path] | index
//   literal := bare word | "quoted string" | {{slot}}

type CondNode =
  | { kind: "and" | "or"; children: CondNode[] }
  | { kind: "clause"; ref: string; op: "truthy" | "eq" | "ne" | "contains" | "not_contains" | "exists"; literal?: string }

function tokenizeCondition(expr: string): string[] | null {
  const tokens: string[] = []
  let i = 0
  while (i < expr.length) {
    const c = expr[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (c === "(" || c === ")") {
      tokens.push(c)
      i++
      continue
    }
    // quoted literal
    if (c === '"' || c === "'") {
      const end = expr.indexOf(c, i + 1)
      if (end === -1) return null
      tokens.push(expr.slice(i, end + 1))
      i = end + 1
      continue
    }
    // {{slot}} literal
    if (expr.startsWith("{{", i)) {
      const end = expr.indexOf("}}", i + 2)
      if (end === -1) return null
      tokens.push(expr.slice(i, end + 2))
      i = end + 2
      continue
    }
    // operator or bare word
    const two = expr.slice(i, i + 2)
    if (two === "==" || two === "!=" || two === "&&" || two === "||") {
      tokens.push(two)
      i += 2
      continue
    }
    const word = expr.slice(i).match(/^[^\s()&|]+/)
    if (!word) return null
    tokens.push(word[0])
    i += word[0].length
  }
  return tokens
}

function parseCondition(expr: string): { ok: true; ast: CondNode } | { ok: false; error: string } {
  const tokens = tokenizeCondition(expr)
  if (!tokens || !tokens.length) return { ok: false, error: "empty condition" }
  let pos = 0

  const peek = () => tokens[pos]
  const eat = () => tokens[pos++]

  function parseOr(): CondNode | null {
    let left = parseAnd()
    if (!left) return null
    const children = [left]
    while (peek() === "||") {
      eat()
      const right = parseAnd()
      if (!right) return null
      children.push(right)
    }
    return children.length === 1 ? left : { kind: "or", children }
  }

  function parseAnd(): CondNode | null {
    let left = parseUnary()
    if (!left) return null
    const children = [left]
    while (peek() === "&&") {
      eat()
      const right = parseUnary()
      if (!right) return null
      children.push(right)
    }
    return children.length === 1 ? left : { kind: "and", children }
  }

  function parseUnary(): CondNode | null {
    if (peek() === "(") {
      eat()
      const inner = parseOr()
      if (!inner || peek() !== ")") return null
      eat()
      return inner
    }
    return parseClause()
  }

  function parseClause(): CondNode | null {
    const ref = eat()
    if (ref === undefined || ref === "(" || ref === ")" || ref === "&&" || ref === "||") return null
    if (!/^[a-zA-Z0-9_.[\]]+$/.test(ref)) return null
    const opTok = peek()
    let op: "truthy" | "eq" | "ne" | "contains" | "not_contains" | "exists" = "truthy"
    let literal: string | undefined
    if (opTok === "==" || opTok === "!=") {
      op = opTok === "==" ? "eq" : "ne"
      eat()
      const lit = eat()
      if (lit === undefined || lit === "(" || lit === ")" || lit === "&&" || lit === "||") return null
      literal = lit
    } else if (opTok === "contains" || opTok === "not") {
      let negate = false
      if (opTok === "not") {
        eat()
        if (peek() !== "contains") return null
        negate = true
      }
      eat() // "contains"
      const lit = eat()
      if (lit === undefined || lit === "(" || lit === ")" || lit === "&&" || lit === "||") return null
      op = negate ? "not_contains" : "contains"
      literal = lit
    } else if (opTok === "exists") {
      op = "exists"
      eat()
    }
    return { kind: "clause", ref, op, literal }
  }

  const ast = parseOr()
  if (!ast) return { ok: false, error: "could not parse condition" }
  if (pos !== tokens.length) return { ok: false, error: `unexpected token "${tokens[pos]}"` }
  return { ok: true, ast }
}

function literalValue(raw: string | undefined, scope: SlotScope): unknown {
  if (raw === undefined) return undefined
  let t = raw.trim()
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) t = t.slice(1, -1)
  if (t === "true") return true
  if (t === "false") return false
  if (t === "null") return null
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t)
  // {{slot}} in a literal resolves too, so `if: "env == {{input.mode}}"` works.
  const slot = t.match(/^\{\{\s*([a-zA-Z0-9_.[\]]+)\s*\}\}$/)
  if (slot) {
    const hit = lookupPath(slot[1], scope)
    return hit.found ? hit.value : undefined
  }
  return t
}

function evalClause(c: Extract<CondNode, { kind: "clause" }>, scope: SlotScope): boolean {
  const hit = lookupPath(c.ref, scope)
  const v = hit.found ? hit.value : undefined
  switch (c.op) {
    case "exists":
      return hit.found && v !== undefined && v !== null && v !== ""
    case "truthy":
      return hit.found && v !== undefined && v !== null && v !== false && v !== "" && !(Array.isArray(v) && v.length === 0)
    case "eq":
      return stringifySlot(v) === stringifySlot(literalValue(c.literal, scope))
    case "ne":
      return stringifySlot(v) !== stringifySlot(literalValue(c.literal, scope))
    case "contains":
    case "not_contains": {
      const needle = stringifySlot(literalValue(c.literal, scope))
      const hit2 = Array.isArray(v) ? v.some((x) => stringifySlot(x).includes(needle)) : stringifySlot(v).includes(needle)
      return c.op === "contains" ? hit2 : !hit2
    }
  }
}

function evalNode(node: CondNode, scope: SlotScope): boolean {
  if (node.kind === "clause") return evalClause(node, scope)
  return node.kind === "and"
    ? node.children.every((c) => evalNode(c, scope))
    : node.children.some((c) => evalNode(c, scope))
}

export function evalCondition(expr: string, scope: SlotScope): boolean {
  const parsed = parseCondition(expr)
  if (!parsed.ok) return false
  return evalNode(parsed.ast, scope)
}

export function checkConditionSyntax(expr: string): string | null {
  const parsed = parseCondition(expr)
  return parsed.ok ? null : parsed.error
}

// Resolve a foreach source: a slot path whose value (or JSON-parsed string) is an array.
export function resolveForeach(source: string, scope: SlotScope): unknown[] | null {
  const hit = lookupPath(source.replace(/^\{\{\s*|\s*\}\}$/g, ""), scope)
  if (!hit.found) return null
  let v = hit.value
  if (typeof v === "string") {
    const parsed = tryJson(v)
    if (parsed === undefined) return null
    v = parsed
  }
  return Array.isArray(v) ? v.slice(0, MAX_FOREACH) : null
}

// Coerce model/user-supplied run inputs against the blueprint's declared spec: drop undeclared keys,
// apply defaults, and cast to the declared type. Returns the cleaned inputs plus the names of required
// inputs that ended up missing or unparseable — the caller turns that into a 422.
export function coerceBlueprintInputs(
  specs: Record<string, DagInputSpec> | undefined,
  raw: Record<string, unknown>,
): { inputs: Record<string, unknown>; missing: string[] } {
  const inputs: Record<string, unknown> = {}
  const missing: string[] = []
  for (const [name, spec] of Object.entries(specs ?? {})) {
    let v = raw[name] !== undefined ? raw[name] : spec.default
    if (v === undefined || v === null || v === "") {
      if (spec.required) missing.push(name)
      continue
    }
    switch (spec.type ?? "string") {
      case "number": {
        const n = typeof v === "number" ? v : Number(String(v).trim())
        if (!Number.isFinite(n)) { if (spec.required) missing.push(name); else inputs[name] = v }
        else inputs[name] = n
        break
      }
      case "boolean":
        inputs[name] = v === true || v === "true" || v === 1 || v === "1" || v === "yes"
        break
      case "json": {
        if (typeof v !== "string") { inputs[name] = v; break }
        try { inputs[name] = JSON.parse(v) } catch { if (spec.required) missing.push(name); else inputs[name] = v }
        break
      }
      default:
        inputs[name] = typeof v === "string" ? v : JSON.stringify(v)
    }
  }
  return { inputs, missing }
}

// Best-effort slot filling for the deterministic blueprint route: the router fires without a
// model call, so required inputs are extracted with simple patterns (quoted text, #channel,
// @user, email, URL, numbers, trigger-stripped remainder). Returns null when any required
// input can't be filled confidently — the caller then falls back to the model planner.
export function fillBlueprintInputs(def: DagBlueprint, prompt: string): Record<string, unknown> | null {
  const specs = def.inputs ?? {}
  const inputs: Record<string, unknown> = {}
  const channelRef = prompt.match(/#([A-Za-z0-9_-]{1,100})/)
  const userRef = prompt.match(/@([A-Za-z0-9_.-]{1,100})/)
  const emailRef = prompt.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)
  const urlRef = prompt.match(/https?:\/\/[^\s)"'<]+/)
  const numRef = prompt.match(/\b(\d{1,6})\b/)
  const quoted = prompt.match(/"([^"]{1,500})"|'([^']{1,500})'/)
  const quotedText = quoted ? (quoted[1] ?? quoted[2])?.trim() : undefined

  // Free-text remainder: the prompt minus the matched trigger phrases and quoted spans.
  let remainder = prompt
  for (const t of def.triggers ?? []) {
    const idx = remainder.toLowerCase().indexOf(t.toLowerCase())
    if (idx >= 0) remainder = remainder.slice(0, idx) + remainder.slice(idx + t.length)
  }
  remainder = remainder.replace(/"[^"]*"|'[^']*'/g, " ").replace(/\s+/g, " ").trim()

  let consumedNumber = false
  const textInputs: string[] = []
  for (const [name, spec] of Object.entries(specs)) {
    const required = spec.required === true && spec.default === undefined
    if (!required && spec.default !== undefined) continue
    const n = name.toLowerCase()
    const type = spec.type ?? "string"
    let v: unknown
    if (/channel/.test(n) && channelRef) v = `#${channelRef[1]}`
    else if (/user|member|recipient/.test(n) && userRef) v = `@${userRef[1]}`
    else if (/email|mail/.test(n) && emailRef) v = emailRef[0]
    else if (/url|link|site|page|endpoint|webhook/.test(n) && urlRef) v = urlRef[0]
    else if (
      (type === "number" || (spec.type === undefined && /^(limit|count|max|amount|timeout|days?|hours?|minutes?)/.test(n))) &&
      numRef
    ) { v = Number(numRef[1]); consumedNumber = true }
    else if (type === "boolean") { if (required) return null }
    else if (type === "json") { if (required) return null }
    else if (type === "string" && required) textInputs.push(name)
    else continue // optional string/number with no pattern hit — leave unset
    if (v !== undefined) inputs[name] = v
  }

  // Free-text inputs: one gets the quoted span or the trigger-stripped remainder; several
  // can't be told apart, so only auto-fill when the split is unambiguous. Slots already claimed
  // by pattern (#channel, @user, email, URL, the consumed number) are stripped from the text.
  if (textInputs.length) {
    let freeText = remainder
    for (const ref of [channelRef?.[0], userRef?.[0], emailRef?.[0], urlRef?.[0]]) {
      if (ref) freeText = freeText.replace(ref, " ")
    }
    if (consumedNumber && numRef) freeText = freeText.replace(numRef[0], " ")
    freeText = freeText.replace(/\s+/g, " ").trim()
    if (textInputs.length === 1) {
      const source = quotedText ?? freeText
      if (!source) return null
      inputs[textInputs[0]] = source.slice(0, 2000)
    } else if (textInputs.length === 2 && quotedText && freeText && freeText !== quotedText) {
      inputs[textInputs[0]] = quotedText.slice(0, 2000)
      inputs[textInputs[1]] = freeText.slice(0, 2000)
    } else {
      return null
    }
  }

  for (const [name, spec] of Object.entries(specs)) {
    if (spec.required === true && spec.default === undefined && inputs[name] === undefined) return null
  }
  return inputs
}
