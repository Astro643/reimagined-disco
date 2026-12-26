// Metadata only: generated file contents stay behind the owned run download endpoint.
export interface AccountArtifact { id: string; runId: string; name: string; size: number; ts: number; at: string }
export interface ArtifactCursor { at: string; id: string; query: string; oldest: boolean }
export const ARTIFACT_PAGE_SIZE = 30
export function artifactQuery(raw: string): string { return raw.split("\u0000").join("").trim().slice(0, 200) }
export function readArtifactCursor(raw: string | null, query: string, oldest: boolean): ArtifactCursor | null {
  if (!raw) return null
  if (raw.length > 2000) throw new Error("Invalid artifact cursor")
  let value: unknown
  try { value = JSON.parse(raw) } catch { throw new Error("Invalid artifact cursor") }
  const c = value as Partial<ArtifactCursor> | null
  if (!c || typeof c.at !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{1,6}Z$/.test(c.at) || !Number.isFinite(Date.parse(c.at)) || typeof c.id !== "string" || !c.id || c.id.length > 200 || c.id.includes("\u0000") || c.query !== query || c.oldest !== oldest) throw new Error("Invalid artifact cursor")
  if (new Date(c.at).toISOString().slice(0, 19) !== c.at.slice(0, 19)) throw new Error("Invalid artifact cursor")
  return c as ArtifactCursor
}
// Only these server-selected direction fragments are interpolated, never user input.
export function artifactListSql(oldest: boolean): string {
  const cmp = oldest ? ">" : "<"
  const order = oldest ? "ASC" : "DESC"
  return `SELECT o.id, o.run_id, o.name, o.size, o.created_at,
    to_char(o.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
    FROM run_outputs o JOIN runs r ON r.id=o.run_id AND r.user_id=o.user_id
    WHERE o.user_id=$1 AND ($2='' OR strpos(lower(o.name),lower($2))>0)
      AND ($3::timestamptz IS NULL OR (o.created_at,o.id) ${cmp} ($3::timestamptz,$4::text))
    ORDER BY o.created_at ${order},o.id ${order} LIMIT $5`
}
