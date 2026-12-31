import { pool, lockAccountForWrite, type ScheduleRow } from "./db.ts"
import { SEARCH_PAGE_SIZE, nextSearchCursor, type WorkspaceSearchCursor, type WorkspaceSearchResult, type ScheduleAttempt } from "./workspace-search.ts"

import { WORKSPACE_SEARCH_SQL } from "./workspace-search-query.ts"
import { ARTIFACT_PAGE_SIZE, artifactListSql, type AccountArtifact, type ArtifactCursor } from "./artifacts.ts"

export async function searchWorkspace(userId: string, query: string, cursor: WorkspaceSearchCursor | null) {
  const { rows } = await pool.query(WORKSPACE_SEARCH_SQL, [userId, query, cursor?.at ?? null, cursor?.entryType ?? "chat", cursor?.id ?? "", SEARCH_PAGE_SIZE + 1])
  const results: WorkspaceSearchResult[] = rows.slice(0,SEARCH_PAGE_SIZE).map((row) => ({ id: String(row.id), entryType: row.entry_type, title: row.title || "Untitled", prompt: row.prompt || "", snippet: row.snippet || "", status: row.status, ts: new Date(row.at).getTime(), at: row.cursor_at, ...(row.run_id ? { runId: row.run_id } : {}), ...(row.size == null ? {} : { size: Number(row.size) }) }))
  return { results, nextCursor: rows.length > SEARCH_PAGE_SIZE && results.length ? nextSearchCursor(results[results.length-1]) : null }
}
export async function ownedSchedule(userId: string, id: string): Promise<ScheduleRow | null> {
  // Paused schedules stay runnable on demand — only the sweeper respects enabled.
  const { rows } = await pool.query("SELECT * FROM schedules WHERE user_id=$1 AND id=$2", [userId,id])
  return rows[0] ?? null
}
export async function beginScheduleAttempt(row: ScheduleRow, requestKey: string, trigger: "manual" | "scheduled") {
  const id = crypto.randomUUID()
  const inserted = await pool.query(`INSERT INTO schedule_attempts (id,user_id,schedule_id,request_key,trigger_source)
    SELECT $1,$2,id,$4,$5 FROM schedules WHERE id=$3 AND user_id=$2
    ON CONFLICT (user_id,schedule_id,request_key) DO NOTHING RETURNING id`, [id,row.user_id,row.id,requestKey,trigger])
  if (inserted.rows.length) return { id: String(inserted.rows[0].id), created: true }
  const existing = await pool.query("SELECT id,status FROM schedule_attempts WHERE user_id=$1 AND schedule_id=$2 AND request_key=$3", [row.user_id,row.id,requestKey])
  if (!existing.rows[0]) throw new Error("This automation is no longer available.")
  return { id: String(existing.rows[0].id), created: inserted.rows.length > 0 }
}
export async function claimScheduleAttempt(id: string, userId: string, planningToken: string | null = null) {
  const result = await pool.query("UPDATE schedule_attempts SET status='planning',planning_token=$3,updated_at=now() WHERE id=$1 AND user_id=$2 AND status='queued' RETURNING id",[id,userId,planningToken])
  return result.rows.length > 0
}
// Run creation and receipt linkage are transactional. Only unlinked planning claims
// expire; a new token fences a stalled worker out of dispatch and finalization.
export async function recoverPlanningScheduleAttempts() {
  const result = await pool.query(`UPDATE schedule_attempts SET status='queued',planning_token=NULL,detail='Recovering an interrupted start.',updated_at=now()
    WHERE status='planning' AND run_id IS NULL AND updated_at < now()-interval '15 minutes' RETURNING id`)
  return result.rows.length
}
export async function queuedScheduleAttempts() {
  const { rows } = await pool.query(`SELECT a.id AS attempt_id,s.* FROM schedule_attempts a JOIN schedules s ON s.id=a.schedule_id AND s.user_id=a.user_id WHERE a.status='queued' AND (s.enabled OR a.trigger_source='manual') ORDER BY a.created_at LIMIT 20`)
  return rows as (ScheduleRow & { attempt_id: string })[]
}
export async function claimScheduledAttempt(row: ScheduleRow, next: Date) {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    await lockAccountForWrite(client, row.user_id)
    const claimed = await client.query("UPDATE schedules SET next_run_at=$3,last_run_at=now() WHERE id=$1 AND user_id=$2 AND enabled AND next_run_at=$4 RETURNING id",[row.id,row.user_id,next,row.next_run_at])
    if (!claimed.rows.length) { await client.query("ROLLBACK"); return null }
    const id = crypto.randomUUID()
    await client.query("INSERT INTO schedule_attempts (id,user_id,schedule_id,request_key,trigger_source) VALUES ($1,$2,$3,$4,'scheduled')",[id,row.user_id,row.id,"scheduled:"+new Date(row.next_run_at).toISOString()])
    await client.query("COMMIT")
    return id
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error }
  finally { client.release() }
}
// Lock the schedule and pending attempt through creation and linkage. A deleted
// schedule cannot dispatch, and a committed run can never be mislabeled as a launch failure.
export async function withScheduledRun<T>(attemptId: string, userId: string, runId: string, kind: string, create: (client: import("pg").PoolClient) => Promise<T>, planningToken: string | null = null): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    await lockAccountForWrite(client, userId)
    // enabled is intentionally not checked: a paused automation can still be run by hand.
    const locked = await client.query(`SELECT a.id FROM schedule_attempts a JOIN schedules s ON s.id=a.schedule_id AND s.user_id=a.user_id WHERE a.id=$1 AND a.user_id=$2 AND a.status='planning' AND (s.enabled OR a.trigger_source='manual') AND a.planning_token IS NOT DISTINCT FROM $3::text FOR UPDATE OF s,a`,[attemptId,userId,planningToken])
    if (!locked.rows.length) throw new Error("Automation was paused, removed, or its planning claim expired before dispatch.")
    const result = await create(client)
    await client.query("UPDATE schedule_attempts SET status='started',detail=NULL,run_id=$3,run_kind=$4,updated_at=now() WHERE id=$1 AND user_id=$2",[attemptId,userId,runId,kind])
    await client.query("COMMIT")
    return result
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error }
  finally { client.release() }
}
export async function createScheduledAgentRun(attemptId: string, userId: string, runId: string, prompt: string, plan: unknown, planningToken: string | null = null) {
  await withScheduledRun(attemptId,userId,runId,"agent",async (client) => {
    await client.query("INSERT INTO runs (id,user_id,kind,prompt,plan) VALUES ($1,$2,'agent',$3,$4::jsonb)",[runId,userId,prompt,JSON.stringify(plan)])
  },planningToken)
}

export async function finishScheduleAttempt(id: string, userId: string, status: string, detail: string | null = null, runId: string | null = null, runKind: string | null = null, planningToken: string | null = null) {
  await pool.query("UPDATE schedule_attempts SET status=$3,detail=$4,run_id=$5,run_kind=$6,updated_at=now() WHERE id=$1 AND user_id=$2 AND status='planning' AND planning_token IS NOT DISTINCT FROM $7::text", [id,userId,status,detail?.slice(0,500) ?? null,runId,runKind,planningToken])
}
export async function recentScheduleAttempts(userId: string): Promise<Record<string,ScheduleAttempt[]>> {
  const { rows } = await pool.query(`SELECT * FROM (
    SELECT a.id,a.schedule_id,a.detail,a.run_id,a.run_kind,a.trigger_source,a.created_at,
      CASE WHEN a.status='started' THEN COALESCE(r.status,d.status,'unavailable')
           WHEN a.status='planning' AND a.updated_at < now()-interval '15 minutes' THEN 'interrupted'
           ELSE a.status END AS status,
      row_number() OVER (PARTITION BY a.schedule_id ORDER BY a.created_at DESC,a.id DESC) AS n
    FROM schedule_attempts a
    JOIN schedules s ON s.id=a.schedule_id AND s.user_id=a.user_id
    LEFT JOIN runs r ON r.id=a.run_id AND r.user_id=a.user_id AND a.run_kind='agent'
    LEFT JOIN dag_runs d ON d.id=a.run_id AND d.user_id=a.user_id AND a.run_kind='blueprint'
    WHERE a.user_id=$1 AND NOT a.hidden
  ) attempts WHERE n<=5 ORDER BY created_at DESC,id DESC`,[userId])
  const result: Record<string,ScheduleAttempt[]> = {}
  for (const row of rows) (result[row.schedule_id] ??= []).push({id:row.id,status:row.status,detail:row.detail,runId:row.run_id,runKind:row.run_kind,trigger:row.trigger_source,createdAt:new Date(row.created_at).toISOString()})
  return result
}

export async function listAccountArtifacts(userId: string, query: string, oldest: boolean, cursor: ArtifactCursor | null) {
  const { rows } = await pool.query(artifactListSql(oldest), [userId, query, cursor?.at ?? null, cursor?.id ?? "", ARTIFACT_PAGE_SIZE + 1])
  const artifacts: AccountArtifact[] = rows.slice(0, ARTIFACT_PAGE_SIZE).map(row => ({ id: String(row.id), runId: String(row.run_id), name: String(row.name), size: Number(row.size), ts: new Date(row.created_at).getTime(), at: String(row.cursor_at) }))
  const last = artifacts[artifacts.length - 1]
  return { artifacts, nextCursor: rows.length > ARTIFACT_PAGE_SIZE && last ? JSON.stringify({ at: last.at, id: last.id, query, oldest }) : null }
}
