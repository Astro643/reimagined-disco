import { withScheduledRun } from "./workspace-store.ts"
import { sql } from "remix/data-table"
import { pool, select, withAccountWrite } from "./db.ts"
import { fillBlueprintInputs, type DagBlueprint, type DagBlueprintRow, type DagRunNodeState, type DagRunRow } from "./dag.ts"

// All DAG persistence. Blueprint rows are versioned: (user_id, key, version) is unique, and a
// key may hold several `active` versions at once — that is the A/B mechanism: triggering by key
// picks one active version weighted by `weight`. Retired versions stay for replay of old runs.
//
// GLOBAL_OWNER marks shared blueprints: every user sees and can run them, but only the operator
// can create or retire them. Personal and global versions of the same key compete by weight.

export const GLOBAL_OWNER = "global"

export async function createBlueprint(
  userId: string,
  key: string,
  definition: DagBlueprint,
  weight: number,
): Promise<DagBlueprintRow> {
  const id = crypto.randomUUID()
  const versionRows = await select<{ next: number }>(
    sql`SELECT COALESCE(MAX(version), 0) + 1 AS next FROM dag_blueprints WHERE user_id = ${userId} AND key = ${key}`,
  )
  const version = Number(versionRows[0]?.next ?? 1)
  await withAccountWrite(userId, client => client.query(
    `INSERT INTO dag_blueprints (id, user_id, key, version, status, weight, definition)
     VALUES ($1, $2, $3, $4, 'active', $5, $6)`,
    [id, userId, key, version, weight, JSON.stringify(definition)],
  ))
  return {
    id,
    user_id: userId,
    key,
    version,
    status: "active",
    weight,
    definition,
    created_at: new Date().toISOString(),
  }
}

export async function listBlueprints(userId: string): Promise<DagBlueprintRow[]> {
  const rows = await select<Record<string, unknown>>(
    sql`SELECT * FROM dag_blueprints WHERE (user_id = ${userId} OR user_id = ${GLOBAL_OWNER}) ORDER BY key, version DESC`,
  )
  return rows.map(mapBlueprint)
}

export async function getBlueprint(id: string, userId: string): Promise<DagBlueprintRow | null> {
  const rows = await select<Record<string, unknown>>(
    sql`SELECT * FROM dag_blueprints WHERE id = ${id} AND (user_id = ${userId} OR user_id = ${GLOBAL_OWNER})`,
  )
  return rows[0] ? mapBlueprint(rows[0]) : null
}

export async function retireBlueprint(id: string, userId: string, allowGlobal = false): Promise<boolean> {
  const result = await pool.query(
    `UPDATE dag_blueprints SET status = 'retired'
     WHERE id = $1 AND status = 'active'
       AND (user_id = $2 OR ($3 AND user_id = $4))`,
    [id, userId, allowGlobal, GLOBAL_OWNER],
  )
  return (result.rowCount ?? 0) > 0
}

// Weighted pick among active versions of a key visible to this user (personal + global).
export async function pickBlueprint(userId: string, key: string): Promise<DagBlueprintRow | null> {
  const rows = (await select<Record<string, unknown>>(
    sql`SELECT * FROM dag_blueprints WHERE (user_id = ${userId} OR user_id = ${GLOBAL_OWNER}) AND key = ${key} AND status = 'active' AND weight > 0`,
  )).map(mapBlueprint)
  if (!rows.length) return null
  const total = rows.reduce((sum, r) => sum + r.weight, 0)
  let roll = Math.random() * total
  for (const row of rows) {
    roll -= row.weight
    if (roll <= 0) return row
  }
  return rows[rows.length - 1]
}

export async function createRun(
  userId: string,
  blueprint: DagBlueprintRow,
  inputs: Record<string, unknown>,
  scheduleAttemptId?: string,
  schedulePlanningToken?: string,
): Promise<DagRunRow> {
  const id = crypto.randomUUID()
  const insert = async (client: Pick<import("pg").PoolClient,"query">) => {
    const created = await client.query(
      `INSERT INTO dag_runs (id, user_id, blueprint_id, blueprint_key, blueprint_version, inputs)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [id, userId, blueprint.id, blueprint.key, blueprint.version, JSON.stringify(inputs)],
    )
    for (const node of blueprint.definition.nodes) {
      await client.query(`INSERT INTO dag_run_nodes (run_id,node_id,status) VALUES ($1,$2,'pending') ON CONFLICT (run_id,node_id) DO NOTHING`,[id,node.id])
    }
    return mapRun(created.rows[0])
  }
  if (scheduleAttemptId) return withScheduledRun(scheduleAttemptId,userId,id,"blueprint",insert,schedulePlanningToken ?? null)
  return withAccountWrite(userId, insert)
}

export async function getRun(id: string, userId?: string): Promise<DagRunRow | null> {
  const rows = await select<Record<string, unknown>>(
    userId === undefined
      ? sql`SELECT * FROM dag_runs WHERE id = ${id}`
      : sql`SELECT * FROM dag_runs WHERE id = ${id} AND user_id = ${userId}`,
  )
  return rows[0] ? mapRun(rows[0]) : null
}

export async function listRuns(userId: string, limit = 50): Promise<DagRunRow[]> {
  const rows = await select<Record<string, unknown>>(
    sql`SELECT * FROM dag_runs WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT ${limit}`,
  )
  return rows.map(mapRun)
}

export async function listRunNodes(runId: string): Promise<DagRunNodeState[]> {
  const rows = await select<Record<string, unknown>>(
    sql`SELECT * FROM dag_run_nodes WHERE run_id = ${runId} ORDER BY node_id`,
  )
  return rows.map((r) => ({
    node_id: String(r.node_id),
    status: r.status as DagRunNodeState["status"],
    attempts: Number(r.attempts ?? 0),
    output: r.output == null ? undefined : String(r.output),
    error: r.error == null ? undefined : String(r.error),
    started_at: r.started_at == null ? undefined : String(r.started_at),
    finished_at: r.finished_at == null ? undefined : String(r.finished_at),
  }))
}

export async function updateNodeState(
  runId: string,
  nodeId: string,
  patch: { [K in keyof DagRunNodeState]?: DagRunNodeState[K] | null },
) {
  const sets: string[] = []
  const values: unknown[] = [runId, nodeId]
  const cols: Record<string, string> = {
    status: "status",
    attempts: "attempts",
    output: "output",
    error: "error",
    started_at: "started_at",
    finished_at: "finished_at",
  }
  for (const [key, col] of Object.entries(cols)) {
    if (key in patch) {
      values.push(patch[key as keyof DagRunNodeState])
      sets.push(`${col} = $${values.length}`)
    }
  }
  if (!sets.length) return
  await pool.query(
    `UPDATE dag_run_nodes SET ${sets.join(", ")} WHERE run_id = $1 AND node_id = $2`,
    values,
  )
}

export async function finishRun(
  runId: string,
  status: DagRunRow["status"],
  result: DagRunRow["result"],
  error?: string,
) {
  await pool.query(
    `UPDATE dag_runs SET status = CASE WHEN cancel_requested THEN 'cancelled' ELSE $2 END, result = CASE WHEN cancel_requested THEN NULL ELSE $3::jsonb END, error = CASE WHEN cancel_requested THEN 'cancelled by user' ELSE $4 END, updated_at = now() WHERE id = $1 AND status = 'processing'`,
    [runId, status, result == null ? null : JSON.stringify(result), error ?? null],
  )
}

export async function touchRun(runId: string) {
  await pool.query(`UPDATE dag_runs SET updated_at = now() WHERE id = $1`, [runId])
}

export async function requestCancel(runId: string, userId: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE dag_runs SET cancel_requested = true WHERE id = $1 AND user_id = $2 AND status = 'processing'`,
    [runId, userId],
  )
  return (result.rowCount ?? 0) > 0
}

export async function isCancelRequested(runId: string): Promise<boolean> {
  const rows = await select<{ cancel_requested: boolean; status: string }>(
    sql`SELECT cancel_requested,status FROM dag_runs WHERE id = ${runId}`,
  )
  return !rows[0] || rows[0].status !== "processing" || rows[0].cancel_requested === true
}

function mapBlueprint(r: Record<string, unknown>): DagBlueprintRow {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    key: String(r.key),
    version: Number(r.version),
    status: r.status as DagBlueprintRow["status"],
    weight: Number(r.weight ?? 100),
    definition: r.definition as DagBlueprint,
    created_at: String(r.created_at),
  }
}

function mapRun(r: Record<string, unknown>): DagRunRow {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    blueprint_id: String(r.blueprint_id),
    blueprint_key: String(r.blueprint_key),
    blueprint_version: Number(r.blueprint_version),
    inputs: (r.inputs ?? {}) as Record<string, unknown>,
    status: r.status as DagRunRow["status"],
    result: (r.result ?? undefined) as DagRunRow["result"],
    error: r.error == null ? undefined : String(r.error),
    cancel_requested: r.cancel_requested === true,
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  }
}


// Compact catalog for the planner: one entry per key (callers order by key/version DESC, so the
// first row seen per key is the highest active version). Inputs render "name*:type" so the model
// can tell required from optional at a glance.
export interface BlueprintCatalogEntry {
  key: string
  name: string
  description?: string
  inputs?: string
}

// The planner can't see the whole library: entries are scored against the prompt (trigger phrases
// count heavy, shared content tokens count light) and only the top slice is injected. Without this
// the catalog grows linearly in prompt tokens — at ~150 blueprints a full dump would cost ~15k
// tokens on every preview. Scoring also *raises* pick accuracy: the model sees the relevant
// automations instead of scrolling past unrelated ones.
const CATALOG_LIMIT = 48
const CAT_STOP = new Set(
  "a an the and or of to in for on at with my your our me we you is are be this that it its as by from".split(" "),
)
const catTokens = (s: string) =>
  s.toLowerCase().match(/[a-z0-9]+/g)?.filter((t) => t.length >= 3 && !CAT_STOP.has(t)) ?? []

function scoreBlueprintRows(rows: DagBlueprintRow[], prompt: string): { row: DagBlueprintRow; score: number; trigger: boolean }[] {
  const seen = new Set<string>()
  const promptTokens = new Set(catTokens(prompt))
  const promptLower = prompt.toLowerCase()
  const scored: { row: DagBlueprintRow; score: number; trigger: boolean }[] = []
  for (const row of rows) {
    if (row.status !== "active" || seen.has(row.key)) continue
    seen.add(row.key)
    let score = 0
    let trigger = false
    for (const t of row.definition.triggers ?? []) {
      if (t && promptLower.includes(t.toLowerCase())) {
        score += 10
        trigger = true
      }
    }
    const hay = catTokens(`${row.key.replace(/[-_]/g, " ")} ${row.definition.name} ${row.definition.description ?? ""}`)
    score += hay.filter((t) => promptTokens.has(t)).length
    scored.push({ row, score, trigger })
  }
  // Stable sort keeps key order on ties; rows arrive ordered by key, version DESC so the first row
  // per key is already the highest active version.
  scored.sort((a, b) => b.score - a.score)
  return scored
}

export async function blueprintCatalogForPrompt(
  userId: string,
  prompt: string,
  limit = CATALOG_LIMIT,
): Promise<BlueprintCatalogEntry[]> {
  const rows = await listBlueprints(userId)
  return scoreBlueprintRows(rows, prompt).slice(0, limit).map(({ row }) => {
    const def = row.definition
    const inputs = Object.entries(def.inputs ?? {})
      .map(([name, spec]) => `${name}${spec.required ? "*" : ""}:${spec.type ?? "string"}`)
      .join(", ")
    return { key: row.key, name: def.name, description: def.description, inputs: inputs || undefined }
  })
}

export interface BlueprintRouteMatch {
  key: string
  name: string
  inputs: Record<string, unknown>
  definition: DagBlueprint
}

// Deterministic automation router — runs before the planner model so a confident match costs no
// model call at all. Deliberately conservative: a declared trigger phrase must appear, the winner
// must beat the runner-up by a margin, and every required input must auto-fill; anything else
// falls through to the model planner (which still gets the scored catalog).
const ROUTE_MIN_SCORE = 15
const ROUTE_MARGIN = 6

export async function matchBlueprintRoute(userId: string, prompt: string): Promise<BlueprintRouteMatch | null> {
  const rows = await listBlueprints(userId)
  const scored = scoreBlueprintRows(rows, prompt)
  const top = scored[0]
  const second = scored[1]
  if (!top || !top.trigger || top.score < ROUTE_MIN_SCORE) return null
  if (second && second.score >= 10 && top.score - second.score < ROUTE_MARGIN) return null
  const inputs = fillBlueprintInputs(top.row.definition, prompt)
  if (!inputs) return null
  return { key: top.row.key, name: top.row.definition.name, inputs, definition: top.row.definition }
}
