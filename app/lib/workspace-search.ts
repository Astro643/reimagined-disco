export type WorkspaceEntryType = "chat" | "run" | "artifact" | "blueprint"
export interface WorkspaceSearchResult {
  id: string
  entryType: WorkspaceEntryType
  title: string
  prompt: string
  snippet: string
  status: string
  ts: number
  at: string
  runId?: string
  size?: number
}
export interface WorkspaceSearchCursor { at: string; entryType: WorkspaceEntryType; id: string }
const TYPES: WorkspaceEntryType[] = ["chat", "run", "artifact", "blueprint"]
export const SEARCH_PAGE_SIZE = 30
export function searchText(raw: string): string { return raw.split("\u0000").join("").trim().slice(0, 200) }
export function readSearchCursor(raw: string | null): WorkspaceSearchCursor | null {
  if (!raw) return null
  if (raw.length > 1000) throw new Error("Invalid search cursor")
  let value: unknown
  try { value = JSON.parse(raw) } catch { throw new Error("Invalid search cursor") }
  const cursor = value as Partial<WorkspaceSearchCursor> | null
  if (!cursor || typeof cursor.at !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{1,6}Z$/.test(cursor.at) || !Number.isFinite(Date.parse(cursor.at)) || typeof cursor.id !== "string" || !cursor.id || cursor.id.length > 200 || cursor.id.includes("\u0000") || !TYPES.includes(cursor.entryType as WorkspaceEntryType)) throw new Error("Invalid search cursor")
  if (new Date(cursor.at).toISOString().slice(0,19) !== cursor.at.slice(0,19)) throw new Error("Invalid search cursor")
  return cursor as WorkspaceSearchCursor
}
export function nextSearchCursor(result: WorkspaceSearchResult): string {
  return JSON.stringify({ at: result.at, entryType: result.entryType, id: result.id })
}
export interface ScheduleAttempt {
  id: string
  status: string
  detail: string | null
  runId: string | null
  runKind: string | null
  trigger: string
  createdAt: string
}
export const activeScheduleAttempt = (status: string) => ["queued", "planning", "processing", "awaiting_approval"].includes(status)
