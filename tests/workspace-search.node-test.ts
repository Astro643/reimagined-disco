import assert from "node:assert/strict"
import { test } from "node:test"
import { activeScheduleAttempt, readSearchCursor, searchText, nextSearchCursor, type WorkspaceSearchResult } from "../app/lib/workspace-search.ts"

test("workspace search normalizes and bounds user input", () => {
  assert.equal(searchText("  100%_Done\u0000  "),"100%_Done")
  assert.equal(searchText("x".repeat(250)).length,200)
})
test("search cursors preserve database microseconds", () => {
  const result = { at:"2026-06-01T09:30:00.123456Z",entryType:"artifact",id:"file-a" } as WorkspaceSearchResult
  assert.deepEqual(readSearchCursor(nextSearchCursor(result)),{at:result.at,entryType:result.entryType,id:result.id})
  assert.equal(readSearchCursor(null),null)
})
test("search cursors reject malformed timestamps, types and IDs", () => {
  for (const raw of ["bad","[]",JSON.stringify({at:"2026-02-31T00:00:00.000000Z",entryType:"chat",id:"a"}),JSON.stringify({at:"tomorrow",entryType:"chat",id:"a"}),JSON.stringify({at:"2026-06-01T00:00:00.000000Z",entryType:"other",id:"a"}),JSON.stringify({at:"2026-06-01T00:00:00.000000Z",entryType:"run",id:"a\u0000b"}),"x".repeat(1001)]) assert.throws(() => readSearchCursor(raw))
})
test("queued and in-flight automation attempts disable another launch", () => {
  for (const status of ["queued","planning","processing","awaiting_approval"]) assert.equal(activeScheduleAttempt(status),true)
  for (const status of ["failed","completed","skipped","interrupted","unavailable"]) assert.equal(activeScheduleAttempt(status),false)
})
