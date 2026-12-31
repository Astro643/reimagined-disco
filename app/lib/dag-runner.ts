import { canResumeUnstartedBlueprint } from "./recovery-retry.ts"
import { executeAgentTool, PREMIUM_TOOLS, type AgentToolContext, type AgentToolCall } from "./agent-tools.ts"
import { APPROVALS_ENABLED, requiresApproval as ruleRequiresApproval, taintsRun, type ApprovalContext } from "./tool-rules.ts"
import {
  coerceBlueprintInputs,
  evalCondition,
  renderTemplate,
  resolveArgs,
  resolveForeach,
  topoLevels,
  type DagBlueprint,
  type DagNode,
  type DagRunRow,
  type SlotScope,
} from "./dag.ts"
import {
  createRun,
  listRunNodes,
  finishRun,
  getBlueprint,
  getRun,
  isCancelRequested,
  pickBlueprint,
  updateNodeState,
} from "./dag-store.ts"

// Executes one dag_runs row to completion in-process (same model as runner.ts: durable state in
// Postgres, live progress only via polling). Nodes dispatch through executeAgentTool so plan
// scope, credit charges and output clipping are identical to agent runs. A restart mid-run
// leaves the row "processing"; resumeDagRuns() picks those up at boot.

const MAX_TOOL_OUTPUT_STORE = 8000
const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s)

interface NodeResult {
  ok: boolean
  output: string
  json?: unknown
  skipped?: boolean
  attempts: number
}

export interface DagRunOutcome {
  status: "completed" | "failed" | "cancelled"
  output?: string
  error?: string
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function runNode(
  node: DagNode,
  scope: SlotScope,
  ctx: AgentToolContext,
  runId: string,
  approvalCtx: ApprovalContext,
): Promise<NodeResult> {
  const attempts = Math.max(1, Math.min(5, node.retry?.attempts ?? 1))
  const backoff = Math.min(10_000, Math.max(0, node.retry?.backoff_ms ?? 500))
  let last: NodeResult = { ok: false, output: "", attempts: 0 }

  const iterations: { item?: unknown; index?: number }[] = node.foreach
    ? (resolveForeach(node.foreach, scope) ?? []).map((item, index) => ({ item, index }))
    : [{}]

  // foreach over a missing/empty source is a skip, not a failure.
  if (node.foreach && !iterations.length) {
    return { ok: true, output: "", json: [], skipped: true, attempts: 0 }
  }

  const collected: unknown[] = []
  let allOk = true
  let combined = ""

  for (const it of iterations) {
    if (await isCancelRequested(runId)) return { ok: false, output: "cancelled by user", attempts: last.attempts }
    const inner: SlotScope = { ...scope, item: it.item, index: it.index }
    const args = resolveArgs(node.args ?? {}, inner)
    const call: AgentToolCall = {
      tool: node.tool,
      label: node.label ?? node.id,
      arguments: (typeof args === "object" && args !== null ? args : {}) as Record<string, unknown>,
    }
    // Same gate the agent runner honours: while approvals are enabled, a call the rules say
    // needs a person must never execute unattended. Blueprint runs have no approval surface,
    // so the node fails loudly instead of bypassing the rule.
    if (APPROVALS_ENABLED && ruleRequiresApproval(call.tool, call.arguments, approvalCtx)) {
      return {
        ok: false,
        output: `"${call.tool}" needs owner approval, which blueprint runs do not support.`,
        attempts: 0,
      }
    }
    let result = { ok: false, output: "" }
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (await isCancelRequested(runId)) return { ok: false, output: "cancelled by user", attempts: last.attempts }
      last.attempts = attempt
      result = await executeAgentTool(call, ctx)
      if (result.ok) break
      if (attempt < attempts && backoff > 0) await sleep(backoff * 2 ** (attempt - 1))
    }
    last.ok = result.ok
    last.output = clip(result.output, MAX_TOOL_OUTPUT_STORE)
    if (!result.ok) allOk = false
    const parsed = tryParseJson(result.output)
    collected.push(parsed !== undefined ? parsed : result.output)
    combined += (combined ? "\n" : "") + result.output
    if (await isCancelRequested(runId)) {
      return { ok: false, output: combined, attempts: last.attempts, json: collected.length > 1 ? collected : collected[0] }
    }
  }

  const single = iterations.length === 1
  return {
    ok: allOk,
    output: clip(combined, MAX_TOOL_OUTPUT_STORE),
    json: single ? collected[0] : collected,
    attempts: last.attempts,
  }
}

function tryParseJson(text: string): unknown {
  const t = text.trim()
  if (!t || !["{", "[", '"', "t", "f", "n"].includes(t[0])) return undefined
  try {
    return JSON.parse(t)
  } catch {
    return undefined
  }
}

// Runs the blueprint stored on the run row. Safe to call once per run id; concurrent calls for
// the same run would double-execute tools, so callers must guarantee single dispatch.
export async function executeDagRun(runId: string, ctx: AgentToolContext): Promise<DagRunOutcome> {
  const run = await getRun(runId)
  if (!run) return { status: "failed", error: "run not found" }
  if (run.status !== "processing") return { status: run.status, error: run.error }

  const blueprintRow = await getBlueprint(run.blueprint_id, run.user_id)
  if (!blueprintRow) {
    await finishRun(runId, "failed", undefined, "blueprint version no longer exists")
    return { status: "failed", error: "blueprint version no longer exists" }
  }
  const blueprint: DagBlueprint = blueprintRow.definition
  const levels = topoLevels(blueprint.nodes)

  // Inputs: declared spec defaults applied, undeclared inputs dropped, types coerced lightly.
  const inputs: Record<string, unknown> = {}
  for (const [name, spec] of Object.entries(blueprint.inputs ?? {})) {
    let v = run.inputs?.[name]
    if (v === undefined || v === null || v === "") v = spec.default
    if (v === undefined) continue
    if (spec.type === "number") v = Number(v)
    if (spec.type === "boolean") v = v === true || v === "true" || v === 1 || v === "1"
    inputs[name] = v
  }

  const scope: SlotScope = { inputs, nodes: new Map() }
  const nodeResults: Record<string, { ok: boolean; output?: string; skipped?: boolean; attempts?: number }> = {}
  // Approval context mirrors the agent runner: openNetwork on every non-free plan, and tainted
  // once any node has returned content a stranger could have written.
  const openNetwork = ctx.free !== true
  let tainted = false
  const approvalCtx: ApprovalContext = { openNetwork, get tainted() { return tainted } }
  let cancelled = false
  let failed = false

  for (const level of levels) {
    if (cancelled || failed) break
    if (await isCancelRequested(runId)) {
      cancelled = true
      break
    }
    // Sequential within a level would be safer for rate limits, but the engine's contract is
    // parallel branches; executeAgentTool calls are independent tool invocations.
    const outcomes = await Promise.allSettled(
      level.map(async (node) => {
        if (cancelled || failed) return
        const deps = node.needs ?? []
        const depFailed = deps.some((d) => {
          const r = scope.nodes.get(d)
          return r !== undefined && !r.ok && !r.skipped
        })
        const depSkipped = deps.some((d) => scope.nodes.get(d)?.skipped)
        const depMissing = deps.some((d) => !scope.nodes.get(d))

        let skipped = false
        let reason = ""
        // A node with no explicit `if` inherits safety: any dep that failed or was skipped
        // skips it too, so empty outputs never flow downstream silently. With an `if`, the
        // condition decides — that is how fallback branches (`if: "search.ok == false"`) work.
        if (depMissing || depFailed || depSkipped) {
          if (node.if === undefined) {
            skipped = true
            reason = depMissing ? "dependency did not run" : depFailed ? "dependency failed" : "dependency skipped"
          }
        }
        if (!skipped && node.if !== undefined && !evalCondition(node.if, scope)) {
          skipped = true
          reason = "condition not met"
        }
        if (skipped) {
          scope.nodes.set(node.id, { ok: false, output: "", json: undefined, skipped: true })
          nodeResults[node.id] = { ok: false, output: "", skipped: true, attempts: 0 }
          await updateNodeState(runId, node.id, { status: "skipped", finished_at: new Date().toISOString() })
          return
        }

        await updateNodeState(runId, node.id, { status: "running", started_at: new Date().toISOString() })
        const result = await runNode(node, scope, { ...ctx, runId }, runId, approvalCtx)
        if (result.ok && result.skipped !== true && taintsRun(node.tool, { openNetwork })) tainted = true
        scope.nodes.set(node.id, { ok: result.ok, output: result.output, json: result.json, skipped: result.skipped === true })
        nodeResults[node.id] = {
          ok: result.ok,
          output: result.output || undefined,
          skipped: result.skipped === true || undefined,
          attempts: result.attempts,
        }
        await updateNodeState(runId, node.id, {
          status: result.skipped ? "skipped" : result.ok ? "ok" : "failed",
          attempts: result.attempts,
          output: result.output || null,
          error: result.ok ? null : clip(result.output, 400) || "node failed",
          finished_at: new Date().toISOString(),
        })
        if (!result.ok && result.skipped !== true) failed = true
      }),
    )
    // Keep the in-process guard until every sibling tool has settled, even on a DB error.
    const failure = outcomes.find((outcome) => outcome.status === "rejected")
    if (failure?.status === "rejected") throw failure.reason
  }

  if (cancelled || (await isCancelRequested(runId))) {
    await finishRun(runId, "cancelled", { nodes: nodeResults }, "cancelled by user")
    return { status: "cancelled" }
  }
  if (failed) {
    await finishRun(runId, "failed", { nodes: nodeResults }, "one or more nodes failed")
    return { status: "failed", error: "one or more nodes failed" }
  }

  let output: string | undefined
  if (blueprint.output?.node) {
    const n = scope.nodes.get(blueprint.output.node)
    output = n?.output
  } else if (blueprint.output?.template) {
    output = renderTemplate(blueprint.output.template, scope)
  }
  await finishRun(runId, "completed", { output, nodes: nodeResults })
  return { status: "completed", output }
}

// Resolve name-shaped inputs ("#general", "@user") into the IDs the blueprint's tools expect.
// Returns null inputs untouched when there is nothing to resolve; unresolved names come back as a list.
export type BlueprintInputResolver = (
  inputs: Record<string, unknown>,
) => Promise<{ inputs: Record<string, unknown>; unresolved: string[] } | null>

// Shared entry point for "run blueprint X with these inputs" — used by the agent-run blueprint
// branch, the scheduler, and any future trigger. Owns the whole validation chain so every caller
// gets identical gating: blueprint must exist and be active, Free plans may not run premium-tool
// blueprints, inputs are coerced against the declared spec, name-shaped Discord refs are resolved,
// then the run row is created and the DAG starts. ctx.runId is overwritten with the dag run id.
export async function startBlueprintRun(opts: {
  userId: string
  key: string
  inputs: Record<string, unknown>
  ctx: AgentToolContext
  resolveInputs?: BlueprintInputResolver
  scheduleAttemptId?: string
  schedulePlanningToken?: string
}): Promise<{ ok: true; run: DagRunRow } | { ok: false; status: number; detail: string }> {
  const blueprint = await pickBlueprint(opts.userId, opts.key)
  if (!blueprint) return { ok: false, status: 404, detail: `No active blueprint named "${opts.key}".` }
  if (opts.ctx.free && blueprint.definition.nodes.some((n) => PREMIUM_TOOLS.has(n.tool)))
    return { ok: false, status: 403, detail: "That automation uses tools that require a Trial plan." }
  const coerced = coerceBlueprintInputs(blueprint.definition.inputs, opts.inputs)
  if (coerced.missing.length)
    return { ok: false, status: 422, detail: `Missing required inputs: ${coerced.missing.join(", ")}.` }
  let inputs = coerced.inputs
  if (opts.resolveInputs) {
    const resolved = await opts.resolveInputs(inputs)
    if (!resolved) return { ok: false, status: 422, detail: "Could not resolve the automation's inputs." }
    if (resolved.unresolved.length)
      return { ok: false, status: 422, detail: `Could not find: ${resolved.unresolved.join(", ")}.` }
    inputs = resolved.inputs
  }
  const run = await createRun(opts.userId, blueprint, inputs, opts.scheduleAttemptId, opts.schedulePlanningToken)
  startDagRun(run.id, { ...opts.ctx, runId: run.id })
  return { ok: true, run }
}

const activeDagRuns = new Set<string>()
export function startDagRun(runId: string, ctx: AgentToolContext) {
  if (activeDagRuns.has(runId)) return
  activeDagRuns.add(runId)
  void executeDagRun(runId, ctx).catch(async (error) => {
    console.error(`dag run ${runId} failed:`, error)
    await finishRun(runId, "failed", undefined, error instanceof Error ? error.message : String(error)).catch(() => {})
  }).finally(() => activeDagRuns.delete(runId))
}

// Recovery dispatches only never-started rows. Started tool actions with unknown
// outcomes are surfaced for review instead of being replayed automatically.
export async function resumeDagRuns(ctxFor: (userId: string) => Promise<AgentToolContext>) {
  const { select } = await import("./db.ts")
  const { sql } = await import("remix/data-table")
  let cursor = ""
  for (;;) {
    const rows = await select<{ id: string; user_id: string }>(
      sql`SELECT id, user_id FROM dag_runs WHERE status = 'processing' AND id > ${cursor} ORDER BY id LIMIT 100`,
    )
    for (const row of rows) {
      if (activeDagRuns.has(row.id)) continue
      // Reserve before the first await so normal dispatch cannot race classification.
      activeDagRuns.add(row.id)
      let dispatched = false
      try {
        const nodes = await listRunNodes(row.id)
        if (!canResumeUnstartedBlueprint(nodes)) {
          await finishRun(row.id, "failed", { nodes: Object.fromEntries(nodes.map((node) => [node.node_id, { ok: node.status === "ok", output: node.output, attempts: node.attempts, skipped: node.status === "skipped" }])) },
            "Interrupted after steps started. Some actions may have completed; review their results before retrying.")
          continue
        }
        const ctx = await ctxFor(row.user_id)
        // Release and hand off synchronously; startDagRun owns the guard from here.
        activeDagRuns.delete(row.id)
        startDagRun(row.id, ctx)
        dispatched = true
      } finally { if (!dispatched) activeDagRuns.delete(row.id) }
    }
    if (rows.length < 100) return
    cursor = rows[rows.length - 1].id
  }
}
