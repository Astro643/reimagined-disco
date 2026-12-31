import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { readSearchCursor } from "../app/lib/workspace-search.ts"

// Dedicated, ephemeral test database only. This file runs in its own Node test process;
// other suites must not receive DATABASE_URL and accidentally access a real database.
const testUrl = process.env.WORKSPACE_TEST_DATABASE_URL

test("workspace search and automation persistence", { skip: !testUrl }, async (t) => {
  const { Pool } = await import("pg")
  const admin = new Pool({ connectionString: testUrl })
  const schema = "workspace_" + randomUUID().replaceAll("-", "")
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const url = new URL(testUrl!)
  url.searchParams.set("options", "-csearch_path=" + schema)
  process.env.DATABASE_URL = url.toString()
  const db = await import("../app/lib/db.ts")
  const store = await import("../app/lib/workspace-store.ts")
  const dag = await import("../app/lib/dag-store.ts")
  const q = (text: string, values: unknown[] = []) => db.pool.query(text,values)
  try {
    await db.initDb()
    await db.initDb() // Existing installations can safely run initialization again.
    await q(`INSERT INTO "user" (id,name,email) VALUES ('alice','Alice','alice@example.test'),('bob','Bob','bob@example.test')`)
    await q(`INSERT INTO runs (id,user_id,prompt,status,result,created_at) VALUES ('run-a','alice','Needle overview','completed','{"answer":"needle result"}','2026-06-01T00:00:00.123456Z'),('run-b','bob','needle private','completed','{}','2026-06-01T00:00:00.123456Z')`)
    await q(`INSERT INTO chat_sessions (id,user_id,messages) VALUES ('shared','alice','[{"role":"user","text":"needle conversation"}]'),('shared','bob','[{"role":"user","text":"needle secret"}]')`)
    await q(`INSERT INTO run_outputs (id,run_id,user_id,name,size,content) VALUES ('file-a','run-a','alice','report.txt',24,'needle 100%_Done content'),('file-b','run-b','bob','private.txt',12,'needle secret'),('inconsistent','run-b','alice','needle.txt',5,'needle')`)
    await q(`INSERT INTO dag_runs (id,user_id,blueprint_id,blueprint_key,blueprint_version,inputs,status,result) VALUES ('dag-a','alice','bp','needle-workflow',1,'{}','completed','{"output":"needle output"}'),('dag-b','bob','bp','needle-private',1,'{}','completed','{}')`)
    await t.test("all four sources are owner-scoped, including artifact parent ownership", async () => {
      const found = await store.searchWorkspace("alice","NEEDLE",null)
      assert.deepEqual(new Set(found.results.map(r=>r.entryType+":"+r.id)),new Set(["chat:shared","run:run-a","artifact:file-a","blueprint:dag-a"]))
      const literal = await store.searchWorkspace("alice","100%_Done",null)
      assert.deepEqual(literal.results.map(r=>r.id),["file-a"])
      assert.equal((await store.searchWorkspace("alice","not-present",null)).results.length,0)
    })
    await t.test("keyset pagination covers more than 50 rows without losing microsecond ties", async () => {
      await q(`INSERT INTO runs (id,user_id,prompt,status,created_at) SELECT 'page-'||lpad(n::text,3,'0'),'alice','page-needle','completed',CASE WHEN n%2=0 THEN '2026-06-02T00:00:00.123456Z'::timestamptz ELSE '2026-06-02T00:00:00.123455Z'::timestamptz END FROM generate_series(1,66) n`)
      const ids: string[] = []
      let cursor: string | null = null
      do {
        const page = await store.searchWorkspace("alice","page-needle",readSearchCursor(cursor))
        ids.push(...page.results.map(r=>r.id))
        cursor = page.nextCursor
        assert.ok(ids.length<=66)
      } while (cursor)
      assert.equal(ids.length,66)
      assert.equal(new Set(ids).size,66)
    })
    await q(`INSERT INTO schedules (id,user_id,prompt,kind,run_at,tz,next_run_at) VALUES ('s-a','alice','summarize','daily','09:00','UTC','2030-01-01T09:00:00Z'),('s-b','bob','private','daily','09:00','UTC','2030-01-01T09:00:00Z')`)
    const schedule = (await store.ownedSchedule("alice","s-a"))!
    await t.test("manual requests deduplicate concurrently and leave cadence unchanged", async () => {
      assert.equal(await store.ownedSchedule("bob","s-a"),null)
      const attempts = await Promise.all(Array.from({length:8},()=>store.beginScheduleAttempt(schedule,"manual:same-key","manual")))
      assert.equal(new Set(attempts.map(a=>a.id)).size,1)
      assert.equal(attempts.filter(a=>a.created).length,1)
      const claims = await Promise.all(attempts.map(a=>store.claimScheduleAttempt(a.id,"alice")))
      assert.equal(claims.filter(Boolean).length,1)
      await store.createScheduledAgentRun(attempts[0].id,"alice","launched-agent","summarize",{steps:[]})
      await store.finishScheduleAttempt(attempts[0].id,"alice","failed","must not overwrite a committed run")
      let recent = await store.recentScheduleAttempts("alice")
      assert.equal(recent["s-a"][0].runId,"launched-agent")
      assert.equal(recent["s-a"][0].status,"processing")
      assert.equal(recent["s-a"][0].detail,null)
      await q("UPDATE runs SET status='completed' WHERE id='launched-agent'")
      recent = await store.recentScheduleAttempts("alice")
      assert.equal(recent["s-a"][0].status,"completed")
      const after = (await store.ownedSchedule("alice","s-a"))!
      assert.equal(new Date(after.next_run_at).toISOString(),new Date(schedule.next_run_at).toISOString())
      assert.equal(after.last_run_at,null)
      assert.equal((await store.recentScheduleAttempts("bob"))["s-a"],undefined)
    })
    await t.test("run insert and receipt roll back together; removed schedules cannot dispatch", async () => {
      const attempt = await store.beginScheduleAttempt(schedule,"manual:rollback","manual")
      await store.claimScheduleAttempt(attempt.id,"alice")
      await assert.rejects(store.withScheduledRun(attempt.id,"alice","rollback-run","agent",async client=>{
        await client.query("INSERT INTO runs (id,user_id,prompt) VALUES ('rollback-run','alice','test')")
        throw new Error("simulated insert failure")
      }))
      assert.equal((await q("SELECT id FROM runs WHERE id='rollback-run'")).rowCount,0)
      assert.equal((await q("SELECT status FROM schedule_attempts WHERE id=$1",[attempt.id])).rows[0].status,"planning")
      await assert.rejects(store.createScheduledAgentRun(attempt.id,"bob","foreign-run","test",{}))
      const paused = await store.beginScheduleAttempt(schedule,"manual:paused","manual")
      await store.claimScheduleAttempt(paused.id,"alice")
      await q("UPDATE schedules SET enabled=false WHERE id='s-a'")
      try {
        await store.createScheduledAgentRun(paused.id,"alice","paused-run","test",{})
        assert.equal((await q("SELECT run_id FROM schedule_attempts WHERE id=$1",[paused.id])).rows[0].run_id,"paused-run")
        assert.equal(await store.claimScheduledAttempt(schedule,new Date("2030-01-02T09:00:00Z")),null)
        await q("UPDATE runs SET status='completed' WHERE id='paused-run'")
      } finally {
        await q("UPDATE schedules SET enabled=true WHERE id='s-a'")
      }
      await q(`INSERT INTO schedules (id,user_id,prompt,kind,run_at,tz,next_run_at) VALUES ('s-removed','alice','removed','daily','09:00','UTC','2030-01-01T09:00:00Z')`)
      const removedSchedule = (await store.ownedSchedule("alice","s-removed"))!
      const removed = await store.beginScheduleAttempt(removedSchedule,"manual:removed","manual")
      await store.claimScheduleAttempt(removed.id,"alice")
      await q("DELETE FROM schedules WHERE id='s-removed'")
      await assert.rejects(store.createScheduledAgentRun(removed.id,"alice","removed-run","test",{}))
      assert.equal((await q("SELECT id FROM runs WHERE id='removed-run'")).rowCount,0)
    })
    await t.test("blueprint creation links the run and node rows before dispatch", async () => {
      const attempt = await store.beginScheduleAttempt(schedule,"manual:dag","manual")
      await store.claimScheduleAttempt(attempt.id,"alice")
      const blueprint = { id:"bp",key:"linked",version:1,definition:{nodes:[{id:"step"}]} } as Parameters<typeof dag.createRun>[1]
      const run = await dag.createRun("alice",blueprint,{},attempt.id)
      assert.equal((await q("SELECT run_id FROM schedule_attempts WHERE id=$1",[attempt.id])).rows[0].run_id,run.id)
      assert.equal((await q("SELECT node_id FROM dag_run_nodes WHERE run_id=$1",[run.id])).rows[0].node_id,"step")
      await q("UPDATE dag_runs SET status='completed' WHERE id=$1",[run.id])
    })
    await t.test("a failed claim leaves queued work recoverable without a duplicate launch", async () => {
      const { queueScheduleRun } = await import("../app/lib/scheduler.ts")
      const original = db.pool.query
      const bound = original.bind(db.pool)
      db.pool.query = ((text: string, values?: unknown[]) => {
        if (typeof text === "string" && text.startsWith("UPDATE schedule_attempts SET status='planning'")) return Promise.reject(new Error("simulated ambiguous claim"))
        return bound(text,values)
      }) as typeof db.pool.query
      let attemptId: string
      try { attemptId = await queueScheduleRun(schedule,"manual:recover-dispatch","manual",false) }
      finally { db.pool.query = original }
      assert.equal((await q("SELECT status FROM schedule_attempts WHERE id=$1",[attemptId!])).rows[0].status,"queued")
      const replay = await queueScheduleRun(schedule,"manual:recover-dispatch","manual",false)
      assert.equal(replay,attemptId!)
      // This fixture has no active plan, so dispatch stops before any model or tool call.
      assert.equal((await q("SELECT status FROM schedule_attempts WHERE id=$1",[replay])).rows[0].status,"skipped")
      await queueScheduleRun(schedule,"manual:recover-dispatch","manual",false)
      assert.equal((await q("SELECT count(*)::int AS n FROM schedule_attempts WHERE request_key='manual:recover-dispatch'")).rows[0].n,1)
    })
    await t.test("expired planners are fenced out of agent and blueprint dispatch", async () => {
      const attempt = await store.beginScheduleAttempt(schedule,"manual:expired-planner","manual")
      assert.equal(await store.claimScheduleAttempt(attempt.id,"alice","old-worker"),true)
      await q("UPDATE schedule_attempts SET updated_at=now()-interval '16 minutes' WHERE id=$1",[attempt.id])
      assert.equal(await store.recoverPlanningScheduleAttempts(),1)
      assert.equal(await store.claimScheduleAttempt(attempt.id,"alice","new-worker"),true)
      await store.finishScheduleAttempt(attempt.id,"alice","failed","old worker",null,null,"old-worker")
      assert.equal((await q("SELECT status FROM schedule_attempts WHERE id=$1",[attempt.id])).rows[0].status,"planning")
      await assert.rejects(store.createScheduledAgentRun(attempt.id,"alice","stale-agent","test",{},"old-worker"))
      const blueprint = { id:"bp",key:"fenced",version:1,definition:{nodes:[{id:"step"}]} } as Parameters<typeof dag.createRun>[1]
      await assert.rejects(dag.createRun("alice",blueprint,{},attempt.id,"old-worker"))
      await store.createScheduledAgentRun(attempt.id,"alice","recovered-agent","test",{},"new-worker")
      await q("UPDATE schedule_attempts SET updated_at=now()-interval '16 minutes' WHERE id=$1",[attempt.id])
      assert.equal(await store.recoverPlanningScheduleAttempts(),0)
      assert.equal((await q("SELECT run_id FROM schedule_attempts WHERE id=$1",[attempt.id])).rows[0].run_id,"recovered-agent")
      await q("UPDATE runs SET status='completed' WHERE id='recovered-agent'")
    })
    await t.test("manual queued attempts recover while paused; automatic attempts wait", async () => {
      const manual = await store.beginScheduleAttempt(schedule,"manual:paused-recovery","manual")
      const automatic = await store.beginScheduleAttempt(schedule,"scheduled:paused-recovery","scheduled")
      await q("UPDATE schedules SET enabled=false WHERE id='s-a'")
      try {
        const queued = await store.queuedScheduleAttempts()
        assert.ok(queued.some(row=>row.attempt_id===manual.id))
        assert.ok(!queued.some(row=>row.attempt_id===automatic.id))
      } finally { await q("UPDATE schedules SET enabled=true WHERE id='s-a'") }
    })
    await t.test("a failed resumable-run scan propagates for automatic retry", async () => {
      const { resumeRuns } = await import("../app/lib/runner.ts")
      const original = db.pool.query
      db.pool.query = (() => Promise.reject(new Error("recovery scan unavailable"))) as typeof db.pool.query
      try { await assert.rejects(resumeRuns(), (error: unknown) => error instanceof Error && (error.message.includes("recovery scan unavailable") || (error.cause instanceof Error && error.cause.message.includes("recovery scan unavailable")))) }
      finally { db.pool.query = original }
    })
    await t.test("scheduled cadence advancement and receipt use one claim", async () => {
      const claimed = await Promise.all([store.claimScheduledAttempt(schedule,new Date("2030-01-02T09:00:00Z")),store.claimScheduledAttempt(schedule,new Date("2030-01-02T09:00:00Z"))])
      assert.equal(claimed.filter(Boolean).length,1)
      assert.equal((await q("SELECT status FROM schedule_attempts WHERE id=$1",[claimed.find(Boolean)])).rows[0].status,"queued")
      assert.ok((await store.queuedScheduleAttempts()).some(row=>row.attempt_id===claimed.find(Boolean)))
    })
    await t.test("history clearing removes searchable finished DAGs but retains replay protection", async () => {
      await db.deleteFinishedRunsFor("alice")
      assert.equal((await store.searchWorkspace("alice","needle",null)).results.length,0)
      const replay = await store.beginScheduleAttempt((await store.ownedSchedule("alice","s-a"))!,"manual:same-key","manual")
      assert.equal(replay.created,false)
      assert.equal(await store.claimScheduleAttempt(replay.id,"alice"),false)
      const exported = await db.exportPersonalData("alice")
      assert.ok(exported.scheduleAttempts.length>0)
      await q("DELETE FROM schedules WHERE id='s-a'")
      assert.equal((await q("SELECT id FROM schedule_attempts WHERE user_id='alice'")).rowCount,0)
    })
  } finally {
    await db.pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})
