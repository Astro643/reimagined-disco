import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { artifactListSql, artifactQuery, readArtifactCursor } from "../app/lib/artifacts.ts"

test("artifact cursors preserve microseconds and bind filename query and order", () => {
  const cursor = { at: "2026-06-01T00:00:00.123456Z", id: "file-a", query: "100%_", oldest: false }
  assert.deepEqual(readArtifactCursor(JSON.stringify(cursor), "100%_", false), cursor)
  assert.equal(readArtifactCursor(null, "", false), null)
  assert.equal(artifactQuery("  a\u0000b  "), "ab")
  assert.equal(artifactQuery("x".repeat(300)).length, 200)
  for (const bad of ["null", "[]", "{}", "not-json", JSON.stringify({ ...cursor, at: "2026-02-30T00:00:00.000000Z" }), JSON.stringify({ ...cursor, id: "" })]) {
    assert.throws(() => readArtifactCursor(bad, "100%_", false))
  }
  assert.throws(() => readArtifactCursor(JSON.stringify(cursor), "different", false))
  assert.throws(() => readArtifactCursor(JSON.stringify(cursor), "100%_", true))
  assert.match(artifactListSql(false), /r\.user_id=o\.user_id/)
  assert.match(artifactListSql(false), /o\.created_at DESC,o\.id DESC/)
  assert.match(artifactListSql(true), /o\.created_at ASC,o\.id ASC/)
})

const testUrl = process.env.WORKSPACE_TEST_DATABASE_URL

test("account artifacts and blueprint privacy persistence", { skip: !testUrl }, async t => {
  const { Pool } = await import("pg")
  const admin = new Pool({ connectionString: testUrl })
  const schema = "privacy_" + randomUUID().replaceAll("-", "")
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const url = new URL(testUrl!)
  url.searchParams.set("options", "-csearch_path=" + schema)
  process.env.DATABASE_URL = url.toString()
  const db = await import("../app/lib/db.ts")
  const workspace = await import("../app/lib/workspace-store.ts")
  const dag = await import("../app/lib/dag-store.ts")
  const q = (text: string, values: unknown[] = []) => db.pool.query(text, values)
  try {
    await db.initDb()
    await db.initDb()
    await q(`INSERT INTO "user" (id,name,email) VALUES ('alice','Alice','alice@example.test'),('bob','Bob','bob@example.test'),('carol','Carol','carol@example.test')`)
    await q(`INSERT INTO runs (id,user_id,prompt,status) VALUES ('a1','alice','private prompt','completed'),('a2','alice','second','completed'),('b1','bob','secret','completed')`)
    await q(`INSERT INTO run_outputs (id,run_id,user_id,name,size,content) VALUES
      ('f1','a1','alice','report.txt',6,'secret'),('f2','a2','alice','report.txt',6,'secret'),
      ('fb','b1','bob','bob.txt',6,'secret'),('bad-a','b1','alice','wrong.txt',6,'secret'),('bad-b','a1','bob','wrong2.txt',6,'secret'),
      ('literal','a1','alice','100%_done.txt',6,'secret')`)
    await t.test("owner and parent must agree; repeated names survive; contents stay private", async () => {
      const found = await workspace.listAccountArtifacts("alice", "", false, null)
      assert.deepEqual(new Set(found.artifacts.map(a => a.id)), new Set(["f1", "f2", "literal"]))
      assert.equal(found.artifacts.filter(a => a.name === "report.txt").length, 2)
      assert.ok(found.artifacts.every(a => !("content" in a) && !("prompt" in a)))
      assert.deepEqual((await workspace.listAccountArtifacts("alice", "100%_", false, null)).artifacts.map(a => a.id), ["literal"])
      assert.deepEqual((await workspace.listAccountArtifacts("bob", "", false, null)).artifacts.map(a => a.id), ["fb"])
      assert.deepEqual((await db.exportPersonalData("alice")).outputs.map(o => String(o.id)).sort(), ["f1", "f2", "literal"])
    })
    await t.test("both sort directions paginate more than 50 files without losing microsecond ties", async () => {
      await q(`INSERT INTO run_outputs (id,run_id,user_id,name,size,content,created_at)
        SELECT 'page-'||lpad(n::text,3,'0'),'a1','alice','page-'||n||'.txt',1,'x',
        CASE WHEN n%2=0 THEN '2026-06-02T00:00:00.123456Z'::timestamptz ELSE '2026-06-02T00:00:00.123455Z'::timestamptz END
        FROM generate_series(1,66) n`)
      const orders: string[][] = []
      for (const oldest of [false, true]) {
        const ids: string[] = []
        let cursor: string | null = null
        do {
          const page = await workspace.listAccountArtifacts("alice", "page-", oldest, readArtifactCursor(cursor, "page-", oldest))
          ids.push(...page.artifacts.map(a => a.id)); cursor = page.nextCursor
          assert.ok(ids.length <= 66)
        } while (cursor)
        assert.equal(ids.length, 66); assert.equal(new Set(ids).size, 66)
        orders.push(ids)
      }
      assert.deepEqual(orders[0], [...orders[1]].reverse())
    })
    await q(`INSERT INTO dag_blueprints (id,user_id,key,version,definition) VALUES ('personal','carol','personal',1,'{}'),('shared','global','shared',1,'{}'),('b-personal','bob','private',1,'{}')`)
    await q(`INSERT INTO dag_runs (id,user_id,blueprint_id,blueprint_key,blueprint_version,inputs,status) VALUES
      ('d-finished','carol','shared','shared',1,'{"message":"private"}','completed'),
      ('d-active','carol','personal','personal',1,'{}','processing'),('d-bob','bob','shared','shared',1,'{}','completed')`)
    await q(`INSERT INTO dag_run_nodes (run_id,node_id,status,output) VALUES ('d-finished','one','ok','private node result'),('d-active','one','pending',NULL),('d-bob','one','ok','bob result')`)
    await t.test("exports include personal definitions, owned blueprint runs and node results only", async () => {
      const data = await db.exportPersonalData("carol")
      assert.deepEqual(data.blueprints.map(b => b.id), ["personal"])
      assert.deepEqual(new Set(data.blueprintRuns.map(r => r.id)), new Set(["d-finished", "d-active"]))
      assert.equal(data.blueprintNodes.length, 2)
      assert.ok(data.blueprintNodes.every(n => n.run_id !== "d-bob"))
    })
    await t.test("cancellation is terminal; deleted rows stop workers; history preserves definitions and others", async () => {
      assert.deepEqual(await db.cancelActiveBlueprintRunsFor("carol"), ["d-active"])
      await dag.finishRun("d-active", "completed", undefined)
      assert.equal((await dag.getRun("d-active"))?.status, "cancelled")
      assert.equal(await dag.isCancelRequested("d-active"), true)
      assert.equal(await dag.isCancelRequested("missing"), true)
      assert.equal(await db.countRunsFor("carol"), 2)
      assert.equal(await db.deleteFinishedRunsFor("carol"), 2)
      assert.equal((await q("SELECT * FROM dag_run_nodes WHERE run_id IN ('d-finished','d-active')")).rowCount, 0)
      assert.equal((await q("SELECT * FROM dag_blueprints WHERE id='personal'")).rowCount, 1)
      assert.equal((await q("SELECT * FROM dag_run_nodes WHERE run_id='d-bob'")).rowCount, 1)
    })
    await t.test("retention removes old terminal blueprint parents and children, not active or recent runs", async () => {
      await q(`INSERT INTO dag_runs (id,user_id,blueprint_id,blueprint_key,blueprint_version,inputs,status,updated_at) VALUES
        ('old','carol','shared','shared',1,'{}','failed',now()-interval '31 days'),
        ('recent','carol','shared','shared',1,'{}','completed',now()),
        ('live','carol','shared','shared',1,'{}','processing',now()-interval '31 days')`)
      await q(`INSERT INTO dag_run_nodes (run_id,node_id,status) VALUES ('old','one','failed'),('recent','one','ok'),('live','one','pending')`)
      await db.purgeStaleBlueprintRuns()
      assert.equal((await q("SELECT * FROM dag_runs WHERE id='old'")).rowCount, 0)
      assert.equal((await q("SELECT * FROM dag_run_nodes WHERE run_id='old'")).rowCount, 0)
      assert.equal((await q("SELECT * FROM dag_runs WHERE id IN ('recent','live')")).rowCount, 2)
    })
    await t.test("account deletion removes personal blueprints and runs of shared blueprints without touching other owners", async () => {
      await db.deleteAccountData("carol", "carol@example.test")
      assert.equal((await q("SELECT * FROM dag_runs WHERE user_id='carol'")).rowCount, 0)
      assert.equal((await q("SELECT * FROM dag_run_nodes WHERE run_id IN ('recent','live')")).rowCount, 0)
      assert.equal((await q("SELECT * FROM dag_blueprints WHERE user_id='carol'")).rowCount, 0)
      assert.equal((await q("SELECT * FROM dag_blueprints WHERE id IN ('shared','b-personal')")).rowCount, 2)
      assert.equal((await q("SELECT * FROM dag_run_nodes WHERE run_id='d-bob'")).rowCount, 1)
      await assert.rejects(db.createRun("late", "carol", "agent", "must not return", {}))
      await assert.rejects(db.saveChatSession("carol", "late-chat", []))
    })
    await t.test("the deletion fence blocks new account data and can be released after a failed attempt", async () => {
      const token = await db.markAccountDeleting("alice", true)
      await assert.rejects(db.markAccountDeleting("alice", true))
      await db.markAccountDeleting("alice", false, "not-the-owner")
      await assert.rejects(db.createRun("blocked", "alice", "agent", "blocked", {}))
      await assert.rejects(db.createRunWithinLimit("blocked-cap", "alice", "agent", "blocked", {}, 100))
      await assert.rejects(db.saveUpload("blocked-file", "alice", "file.txt", "private"))
      await assert.rejects(db.saveChatSession("alice", "blocked-chat", []))
      await assert.rejects(db.saveDiscordConnection("alice", "guild-blocked", "Guild", "discord-user"))
      await assert.rejects(db.createSchedule("blocked-schedule", "alice", "blocked", { kind: "daily", runAt: "09:00" }, "UTC", new Date()))
      await q(`UPDATE "user" SET data_deletion_started_at=now()-interval '16 minutes' WHERE id='alice'`)
      const replacement = await db.markAccountDeleting("alice", true)
      await assert.rejects(db.assertAccountDeletionToken("alice", token))
      await assert.rejects(db.deleteAccountData("alice", "alice@example.test", token))
      await db.markAccountDeleting("alice", false, token)
      await assert.rejects(db.createRun("still-blocked", "alice", "agent", "blocked", {}))
      await db.assertAccountDeletionToken("alice", replacement)
      await db.markAccountDeleting("alice", false, replacement)
      await db.createRun("allowed", "alice", "agent", "allowed", {})
      assert.ok(await db.getRun("allowed"))
    })
  } finally {
    await db.pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})
