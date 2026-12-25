export const WORKSPACE_SEARCH_SQL = `
WITH entries AS (
  SELECT c.id, 'chat'::text AS entry_type, COALESCE(NULLIF(c.title,''), LEFT(c.messages->0->>'text',100), 'Conversation') AS title,
    COALESCE(c.messages->0->>'text','') AS prompt,
    LEFT(COALESCE((SELECT substring(m->>'text' FROM greatest(1,strpos(lower(m->>'text'),lower($2))-60) FOR 220) FROM jsonb_array_elements(c.messages) m WHERE strpos(lower(COALESCE(m->>'text','')),lower($2)) > 0 LIMIT 1), c.messages->0->>'text',''),220) AS snippet,
    'completed'::text AS status, c.updated_at AS at, NULL::text AS run_id, NULL::integer AS size
  FROM chat_sessions c WHERE c.user_id=$1 AND (strpos(lower(COALESCE(c.title,'')),lower($2))>0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(c.messages) m WHERE strpos(lower(COALESCE(m->>'text','')),lower($2))>0))
  UNION ALL
  SELECT r.id, 'run', COALESCE(NULLIF(r.title,''),LEFT(r.prompt,100)), r.prompt,
    LEFT(COALESCE(r.result->>'answer',r.result->>'summary',r.prompt),220), r.status, r.created_at, r.id, NULL::integer
  FROM runs r WHERE r.user_id=$1 AND (strpos(lower(COALESCE(r.title,'') || ' ' || r.prompt || ' ' || COALESCE(r.result::text,'')),lower($2))>0)
  UNION ALL
  SELECT o.id, 'artifact', o.name, r.prompt,
    substring(o.content FROM greatest(1,strpos(lower(o.content),lower($2))-60) FOR 220), r.status, o.created_at, o.run_id, o.size
  FROM run_outputs o JOIN runs r ON r.id=o.run_id AND r.user_id=o.user_id
  WHERE o.user_id=$1 AND strpos(lower(o.name || ' ' || o.content),lower($2))>0
  UNION ALL
  SELECT d.id, 'blueprint', d.blueprint_key, d.blueprint_key,
    LEFT(COALESCE(d.result->>'output',d.error,d.blueprint_key),220), d.status, d.created_at, d.id, NULL::integer
  FROM dag_runs d WHERE d.user_id=$1 AND strpos(lower(d.blueprint_key || ' ' || COALESCE(d.result::text,'') || ' ' || COALESCE(d.error,'')),lower($2))>0
)
SELECT *, to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
FROM entries
WHERE ($3::timestamptz IS NULL OR (at,entry_type,id) < ($3::timestamptz,$4::text,$5::text))
ORDER BY at DESC,entry_type DESC,id DESC LIMIT $6
`
