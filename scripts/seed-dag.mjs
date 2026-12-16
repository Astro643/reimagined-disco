// Seeds starter DAG blueprints. Usage:
//   DATABASE_URL=... node scripts/seed-dag.mjs <user_id|global> [user_id|global ...]
// "global" publishes shared blueprints every user can see and run (operator-only via the API;
// this script writes directly). Idempotent per owner+key+version.

import { randomUUID } from "node:crypto"
import pg from "pg"

const userIds = process.argv.slice(2)
if (!userIds.length) {
  console.error("usage: DATABASE_URL=... node scripts/seed-dag.mjs <user_id> [...]")
  process.exit(1)
}

const BLUEPRINTS = [
  {
    key: "web-top-stories",
    weight: 100,
    definition: {
      name: "Web top stories → artifact",
      description: "Search the web for a topic and save the results as an artifact.",
      triggers: ["search the web for", "look up", "find news about"],
      inputs: { topic: { type: "string", required: true } },
      nodes: [
        {
          id: "search",
          tool: "sandbox_web_search",
          label: "Web search",
          args: { query: "{{input.topic}}" },
        },
        {
          id: "save",
          tool: "artifact",
          label: "Save results",
          needs: ["search"],
          if: "search.ok",
          args: { action: "write", name: "search-{{input.topic}}.md", content: "# {{input.topic}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Saved search results for {{input.topic}}." },
    },
  },
  {
    key: "parallel-news-digest",
    weight: 100,
    definition: {
      name: "Parallel news digest",
      description: "Two web searches run in parallel, then both are saved together.",
      inputs: { topic_a: { type: "string", required: true }, topic_b: { type: "string", required: true } },
      nodes: [
        { id: "search_a", tool: "sandbox_web_search", args: { query: "{{input.topic_a}}" } },
        { id: "search_b", tool: "sandbox_web_search", args: { query: "{{input.topic_b}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["search_a", "search_b"],
          if: "search_a.ok || search_b.ok",
          args: {
            action: "write",
            name: "digest.md",
            content: "# {{input.topic_a}}\n\n{{search_a.output}}\n\n# {{input.topic_b}}\n\n{{search_b.output}}",
          },
        },
      ],
      output: { template: "Digest saved." },
    },
  },
  {
    key: "topic-foreach-digest",
    weight: 100,
    definition: {
      name: "Per-topic digest (foreach)",
      description: "Search each topic in a JSON array input, one node run per item.",
      inputs: { topics: { type: "json", required: true } },
      nodes: [
        {
          id: "search_each",
          tool: "sandbox_web_search",
          foreach: "{{input.topics}}",
          args: { query: "latest news: {{item}}" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["search_each"],
          args: { action: "write", name: "topics-digest.md", content: "{{search_each.output}}" },
        },
      ],
      output: { template: "Searched {{input.topics}} topics." },
    },
  },
  {
    key: "search-outage-alert",
    weight: 100,
    definition: {
      name: "Outage keyword alert",
      description: "Search for a service status; branch on whether 'outage' appears.",
      inputs: { service: { type: "string", required: true } },
      nodes: [
        { id: "check", tool: "sandbox_web_search", args: { query: "{{input.service}} outage status today" } },
        {
          id: "alert",
          tool: "artifact",
          needs: ["check"],
          if: "check.ok && check.output contains outage",
          args: { action: "write", name: "ALERT.md", content: "# OUTAGE ALERT: {{input.service}}\n\n{{check.output}}" },
        },
        {
          id: "allclear",
          tool: "artifact",
          needs: ["check"],
          if: "check.ok && check.output not contains outage",
          args: { action: "write", name: "status.md", content: "# {{input.service}} looks fine\n\n{{check.output}}" },
        },
      ],
      output: { template: "Status check done for {{input.service}}." },
    },
  },
  {
    key: "deep-research-save",
    weight: 100,
    definition: {
      name: "Deep research → artifact (Trial)",
      description: "Parallel deep-research report saved as a file. Premium tool.",
      inputs: { question: { type: "string", required: true } },
      nodes: [
        { id: "research", tool: "sandbox_research", label: "Deep research", args: { objective: "{{input.question}}" }, retry: { attempts: 2, backoff_ms: 5000 } },
        {
          id: "save",
          tool: "artifact",
          needs: ["research"],
          if: "research.ok",
          args: { action: "write", name: "research.md", content: "# {{input.question}}\n\n{{research.output}}" },
        },
      ],
      output: { node: "research" },
    },
  },
  {
    key: "discord-channel-inventory",
    weight: 100,
    definition: {
      name: "Discord channel inventory",
      description: "List channels in the linked Discord server and save the inventory.",
      nodes: [
        { id: "channels", tool: "discord_list_channels", label: "List channels" },
        {
          id: "save",
          tool: "artifact",
          needs: ["channels"],
          if: "channels.ok",
          args: { action: "write", name: "channels.md", content: "# Channel inventory\n\n{{channels.output}}" },
        },
      ],
      output: { template: "Channel inventory saved." },
    },
  },
  {
    key: "gmail-inbox-scan",
    weight: 100,
    definition: {
      name: "Gmail inbox scan → artifact",
      description: "Fetch recent Gmail messages via the connected account and save them.",
      inputs: { max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          label: "Fetch Gmail messages",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "inbox.md", content: "# Inbox snapshot\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Inbox snapshot saved." },
    },
  },
  {
    key: "calendar-today",
    weight: 100,
    definition: {
      name: "Today's calendar events → artifact",
      description: "List calendar events between two ISO timestamps via the connected account.",
      inputs: {
        day_start: { type: "string" },
        day_end: { type: "string" },
      },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          label: "List calendar events",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 20 } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["events"],
          if: "events.ok",
          args: { action: "write", name: "calendar.md", content: "# Calendar\n\n{{events.output}}" },
        },
      ],
      output: { template: "Calendar snapshot saved." },
    },
  },
  {
    key: "health-ping-example",
    weight: 100,
    definition: {
      name: "HTTP health check with retry",
      description: "GET a URL with retries; save the status. Demonstrates retry/backoff.",
      inputs: { url: { type: "string", required: true } },
      nodes: [
        {
          id: "ping",
          tool: "http_request",
          label: "HTTP GET",
          args: { url: "{{input.url}}", method: "GET" },
          retry: { attempts: 3, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["ping"],
          args: { action: "write", name: "health.md", content: "# {{input.url}}\n\n{{ping.output}}" },
        },
      ],
      output: { template: "Checked {{input.url}}." },
    },
  },
  {
    key: "ab-search-v1",
    weight: 50,
    definition: {
      name: "A/B variant: terse search",
      description: "Weighted A/B variant of web-top-stories — concise query.",
      inputs: { topic: { type: "string", required: true } },
      nodes: [
        { id: "search", tool: "sandbox_web_search", args: { query: "{{input.topic}} (brief)" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["search"],
          args: { action: "write", name: "ab-brief.md", content: "{{search.output}}" },
        },
      ],
      output: { template: "Brief saved." },
    },
  },
]

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
let inserted = 0
let skipped = 0
for (const userId of userIds) {
  for (const bp of BLUEPRINTS) {
    const existing = await pool.query(
      `SELECT 1 FROM dag_blueprints WHERE user_id=$1 AND key=$2 AND version=1`,
      [userId, bp.key],
    )
    if (existing.rowCount) {
      skipped++
      continue
    }
    await pool.query(
      `INSERT INTO dag_blueprints (id,user_id,key,version,status,weight,definition)
       VALUES ($1,$2,$3,1,'active',$4,$5)`,
      [randomUUID(), userId, bp.key, bp.weight, JSON.stringify(bp.definition)],
    )
    inserted++
    console.log(`seeded ${bp.key} -> ${userId}`)
  }
}
console.log(`done: ${inserted} inserted, ${skipped} already present`)
await pool.end()
