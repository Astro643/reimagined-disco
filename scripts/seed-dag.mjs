// Seeds starter DAG blueprints. Usage:
//   DATABASE_URL=... node scripts/seed-dag.mjs <user_id|global> [user_id|global ...]
// "global" publishes shared blueprints every user can see and run (operator-only via the API;
// this script writes directly). Idempotent per owner+key+version.

import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import pg from "pg"
import batch6 from "./blueprints-extra/batch6.mjs"
import batch7 from "./blueprints-extra/batch7.mjs"
import batch8 from "./blueprints-extra/batch8.mjs"
import batch9 from "./blueprints-extra/batch9.mjs"
import batch10 from "./blueprints-extra/batch10.mjs"
import TRIGGER_BACKFILL from "./blueprints-extra/triggers.mjs"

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
  // ---- batch 2: connector + cross-tool workflows ----
  {
    key: "gmail-unread-brief",
    weight: 100,
    definition: {
      name: "Gmail unread brief → artifact",
      description: "Fetch unread Gmail messages and save a readable brief.",
      inputs: { max_results: { type: "number", default: 20 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          label: "Fetch unread email",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: "{{input.max_results}}", label_ids: ["INBOX", "UNREAD"], include_payload: false } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "unread-brief.md", content: "# Unread inbox\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Unread brief saved." },
    },
  },
  {
    key: "email-to-discord",
    weight: 100,
    definition: {
      name: "Email digest → Discord",
      description: "Fetch recent Gmail and post a digest to a Discord channel.",
      inputs: { channel_id: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          label: "Fetch Gmail",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📬 Email digest:\n{{fetch.output}}" },
        },
      ],
      output: { template: "Digest posted to Discord." },
    },
  },
  {
    key: "standup-post",
    weight: 100,
    definition: {
      name: "Today's events → Discord standup",
      description: "Pull calendar events for a window and post a standup summary.",
      inputs: {
        channel_id: { type: "string", required: true },
        day_start: { type: "string" },
        day_end: { type: "string" },
      },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          label: "List events",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 20, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["events"],
          if: "events.ok",
          args: { channel_id: "{{input.channel_id}}", content: "☀️ Today's standup:\n{{events.output}}" },
        },
      ],
      output: { template: "Standup posted." },
    },
  },
  {
    key: "meeting-prep-brief",
    weight: 100,
    definition: {
      name: "Meeting prep brief",
      description: "Calendar events + web research on the topic run in parallel, merged into a brief.",
      inputs: {
        channel_id: { type: "string", required: true },
        topic: { type: "string", required: true },
        day_start: { type: "string" },
        day_end: { type: "string" },
      },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          label: "Calendar",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 10 } },
        },
        {
          id: "research",
          tool: "sandbox_web_search",
          label: "Topic research",
          args: { query: "{{input.topic}} latest news key facts" },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["events", "research"],
          if: "events.ok || research.ok",
          args: {
            channel_id: "{{input.channel_id}}",
            content: "📋 Prep brief for {{input.topic}}\n\n— Calendar —\n{{events.output}}\n\n— Research —\n{{research.output}}",
          },
        },
      ],
      output: { template: "Prep brief posted." },
    },
  },
  {
    key: "weekly-compile",
    weight: 100,
    definition: {
      name: "Weekly compile (3 sources)",
      description: "Gmail + Calendar + GitHub in parallel, compiled into one artifact.",
      inputs: {
        repo: { type: "string" },
        day_start: { type: "string" },
        day_end: { type: "string" },
      },
      nodes: [
        {
          id: "email",
          tool: "composio_execute",
          label: "Gmail",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: 15, include_payload: false } },
        },
        {
          id: "calendar",
          tool: "composio_execute",
          label: "Calendar",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 15 } },
        },
        {
          id: "github",
          tool: "composio_execute",
          label: "GitHub",
          if: "input.repo exists",
          args: { tool_slug: "GITHUB_LIST_REPOSITORY_ISSUES", arguments: { owner: "{{input.repo}}", repo: "{{input.repo}}", state: "open", per_page: 10 } },
        },
        {
          id: "compile",
          tool: "artifact",
          needs: ["email", "calendar", "github"],
          if: "email.ok || calendar.ok || github.ok",
          args: {
            action: "write",
            name: "weekly-compile.md",
            content: "# Weekly compile\n\n## Email\n{{email.output}}\n\n## Calendar\n{{calendar.output}}\n\n## GitHub\n{{github.output}}",
          },
        },
      ],
      output: { template: "Weekly compile saved." },
    },
  },
  {
    key: "email-action-items",
    weight: 100,
    definition: {
      name: "Email action items",
      description: "Fetch email, branch on whether action items were found.",
      inputs: { max_results: { type: "number", default: 20 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          label: "Fetch Gmail",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "triage",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "inbox-triage.md", content: "# Triage\n\n{{fetch.output}}" },
        },
        {
          id: "flagged",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.output contains action",
          args: { action: "write", name: "ACTION-ITEMS.md", content: "# Needs action\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Triage complete." },
    },
  },
  {
    key: "github-issues-digest",
    weight: 100,
    definition: {
      name: "GitHub open issues digest",
      description: "List open issues for a repo and save a digest.",
      inputs: { repo: { type: "string", required: true } },
      nodes: [
        {
          id: "issues",
          tool: "composio_execute",
          label: "List issues",
          args: { tool_slug: "GITHUB_LIST_REPOSITORY_ISSUES", arguments: { owner: "{{input.repo}}", repo: "{{input.repo}}", state: "open", per_page: 20 } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["issues"],
          if: "issues.ok",
          args: { action: "write", name: "issues.md", content: "# Open issues — {{input.repo}}\n\n{{issues.output}}" },
        },
      ],
      output: { template: "Issue digest saved." },
    },
  },
  {
    key: "search-to-discord",
    weight: 100,
    definition: {
      name: "Web research → Discord post",
      description: "Search the web and post findings straight to a channel.",
      inputs: { channel_id: { type: "string", required: true }, query: { type: "string", required: true } },
      nodes: [
        { id: "search", tool: "sandbox_web_search", args: { query: "{{input.query}}" } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["search"],
          if: "search.ok",
          args: { channel_id: "{{input.channel_id}}", content: "🔍 {{input.query}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Posted to Discord." },
    },
  },
  {
    key: "connector-health-check",
    weight: 100,
    definition: {
      name: "Connector health check",
      description: "Probe Gmail + Calendar connectivity in parallel, report to artifact.",
      nodes: [
        {
          id: "gmail",
          tool: "composio_search_tools",
          label: "Gmail tools",
          args: { query: "fetch recent emails", toolkit: "gmail" },
        },
        {
          id: "calendar",
          tool: "composio_search_tools",
          label: "Calendar tools",
          args: { query: "list calendar events", toolkit: "googlecalendar" },
        },
        {
          id: "report",
          tool: "artifact",
          needs: ["gmail", "calendar"],
          args: {
            action: "write",
            name: "connector-health.md",
            content: "# Connector health\n\n## Gmail\n{{gmail.output}}\n\n## Calendar\n{{calendar.output}}",
          },
        },
      ],
      output: { template: "Health check saved." },
    },
  },
  // ---- batch 3: Discord-native workflows ----
  {
    key: "discord-server-snapshot",
    weight: 100,
    definition: {
      name: "Server snapshot",
      description: "Guild info + channels + roles in parallel, compiled into one artifact.",
      nodes: [
        { id: "guild", tool: "discord_get_guild", args: {} },
        { id: "channels", tool: "discord_list_channels", args: {} },
        { id: "roles", tool: "discord_list_roles", args: {} },
        {
          id: "report",
          tool: "artifact",
          needs: ["guild", "channels", "roles"],
          if: "guild.ok || channels.ok || roles.ok",
          args: {
            action: "write",
            name: "server-snapshot.md",
            content: "# Server snapshot\n\n## Guild\n{{guild.output}}\n\n## Channels\n{{channels.output}}\n\n## Roles\n{{roles.output}}",
          },
        },
      ],
      output: { template: "Snapshot saved." },
    },
  },
  {
    key: "discord-channel-audit",
    weight: 100,
    definition: {
      name: "Channel audit",
      description: "Inventory all channels with topics into an artifact.",
      nodes: [
        { id: "channels", tool: "discord_list_channels", args: {} },
        {
          id: "save",
          tool: "artifact",
          needs: ["channels"],
          if: "channels.ok",
          args: { action: "write", name: "channel-audit.md", content: "# Channel audit\n\n{{channels.output}}" },
        },
      ],
      output: { template: "Audit saved." },
    },
  },
  {
    key: "discord-role-inventory",
    weight: 100,
    definition: {
      name: "Role inventory",
      description: "List all roles and save the inventory.",
      nodes: [
        { id: "roles", tool: "discord_list_roles", args: {} },
        {
          id: "save",
          tool: "artifact",
          needs: ["roles"],
          if: "roles.ok",
          args: { action: "write", name: "roles.md", content: "# Roles\n\n{{roles.output}}" },
        },
      ],
      output: { template: "Role inventory saved." },
    },
  },
  {
    key: "discord-member-digest",
    weight: 100,
    definition: {
      name: "Member digest",
      description: "List up to 100 members and save a roster.",
      inputs: { limit: { type: "number", default: 100 } },
      nodes: [
        { id: "members", tool: "discord_list_members", args: { limit: "{{input.limit}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["members"],
          if: "members.ok",
          args: { action: "write", name: "members.md", content: "# Members\n\n{{members.output}}" },
        },
      ],
      output: { template: "Member digest saved." },
    },
  },
  {
    key: "discord-message-archive",
    weight: 100,
    definition: {
      name: "Message archive",
      description: "Read recent messages from a channel into an artifact.",
      inputs: { channel_id: { type: "string", required: true }, limit: { type: "number", default: 50 } },
      nodes: [
        { id: "read", tool: "discord_read_messages", args: { channel_id: "{{input.channel_id}}", limit: "{{input.limit}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["read"],
          if: "read.ok",
          args: { action: "write", name: "archive.md", content: "# Messages\n\n{{read.output}}" },
        },
      ],
      output: { template: "Archive saved." },
    },
  },
  {
    key: "discord-announcement",
    weight: 100,
    definition: {
      name: "Post announcement",
      description: "Send a message to a channel.",
      inputs: { channel_id: { type: "string", required: true }, message: { type: "string", required: true } },
      nodes: [
        { id: "post", tool: "discord_send_message", args: { channel_id: "{{input.channel_id}}", content: "{{input.message}}" } },
      ],
      output: { template: "Posted." },
    },
  },
  {
    key: "discord-channel-create-log",
    weight: 100,
    definition: {
      name: "Create channel + confirm",
      description: "Create a channel then post confirmation in another channel.",
      inputs: {
        name: { type: "string", required: true },
        type: { type: "string", default: "text" },
        topic: { type: "string" },
        confirm_channel_id: { type: "string" },
      },
      nodes: [
        {
          id: "create",
          tool: "discord_create_channel",
          args: { name: "{{input.name}}", type: "{{input.type}}", topic: "{{input.topic}}" },
        },
        {
          id: "confirm",
          tool: "discord_send_message",
          needs: ["create"],
          if: "create.ok && input.confirm_channel_id exists",
          args: { channel_id: "{{input.confirm_channel_id}}", content: "Created channel: {{input.name}}" },
        },
      ],
      output: { template: "Channel created." },
    },
  },
  {
    key: "discord-topic-update",
    weight: 100,
    definition: {
      name: "Update channel topic",
      description: "Set a channel topic and confirm.",
      inputs: { channel_id: { type: "string", required: true }, topic: { type: "string", required: true } },
      nodes: [
        { id: "edit", tool: "discord_edit_channel", args: { channel_id: "{{input.channel_id}}", topic: "{{input.topic}}" } },
      ],
      output: { template: "Topic updated." },
    },
  },
  {
    key: "discord-role-announce",
    weight: 100,
    definition: {
      name: "Create role + announce",
      description: "Create a role then post about it.",
      inputs: { name: { type: "string", required: true }, channel_id: { type: "string" } },
      nodes: [
        { id: "role", tool: "discord_create_role", args: { name: "{{input.name}}" } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["role"],
          if: "role.ok && input.channel_id exists",
          args: { channel_id: "{{input.channel_id}}", content: "New role created: {{input.name}}" },
        },
      ],
      output: { template: "Role created." },
    },
  },
  {
    key: "discord-moderation-log",
    weight: 100,
    definition: {
      name: "Moderation log",
      description: "Read a channel and archive it as a moderation log.",
      inputs: { channel_id: { type: "string", required: true }, limit: { type: "number", default: 100 } },
      nodes: [
        { id: "read", tool: "discord_read_messages", args: { channel_id: "{{input.channel_id}}", limit: "{{input.limit}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["read"],
          if: "read.ok",
          args: { action: "write", name: "mod-log.md", content: "# Mod log\n\n{{read.output}}" },
        },
      ],
      output: { template: "Mod log saved." },
    },
  },
  {
    key: "discord-welcome-post",
    weight: 100,
    definition: {
      name: "Welcome post",
      description: "Post a welcome message with optional member mention.",
      inputs: { channel_id: { type: "string", required: true }, member: { type: "string" } },
      nodes: [
        {
          id: "post",
          tool: "discord_send_message",
          args: {
            channel_id: "{{input.channel_id}}",
            content: "{{input.member}}Welcome to the server! Introduce yourself in <#{{input.channel_id}}>. 🎉",
          },
        },
      ],
      output: { template: "Welcome posted." },
    },
  },
  {
    key: "discord-permission-review",
    weight: 100,
    definition: {
      name: "Permission review",
      description: "Channels + roles combined into a permission review artifact.",
      nodes: [
        { id: "channels", tool: "discord_list_channels", args: {} },
        { id: "roles", tool: "discord_list_roles", args: {} },
        {
          id: "save",
          tool: "artifact",
          needs: ["channels", "roles"],
          if: "channels.ok || roles.ok",
          args: {
            action: "write",
            name: "permission-review.md",
            content: "# Permission review\n\n## Channels\n{{channels.output}}\n\n## Roles\n{{roles.output}}",
          },
        },
      ],
      output: { template: "Review saved." },
    },
  },
  // ---- batch 3: connector workflows ----
  {
    key: "gmail-latest-brief",
    weight: 100,
    definition: {
      name: "Latest email brief",
      description: "Fetch the newest emails and save a brief.",
      inputs: { max_results: { type: "number", default: 5 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "latest-emails.md", content: "# Latest emails\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Brief saved." },
    },
  },
  {
    key: "gmail-search-saved",
    weight: 100,
    definition: {
      name: "Gmail search → artifact",
      description: "Search Gmail with a query and save results.",
      inputs: { query: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { query: "{{input.query}}", max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "gmail-search.md", content: "# Search: {{input.query}}\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Results saved." },
    },
  },
  {
    key: "calendar-week-ahead",
    weight: 100,
    definition: {
      name: "Week ahead calendar",
      description: "Events for the next 7 days saved to an artifact.",
      inputs: { day_start: { type: "string" }, day_end: { type: "string" } },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 50, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["events"],
          if: "events.ok",
          args: { action: "write", name: "week-ahead.md", content: "# Week ahead\n\n{{events.output}}" },
        },
      ],
      output: { template: "Calendar saved." },
    },
  },
  {
    key: "calendar-free-slots",
    weight: 100,
    definition: {
      name: "Find free slots",
      description: "Pull events then compute gaps with a sandbox script.",
      inputs: { day_start: { type: "string" }, day_end: { type: "string" } },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 50, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "gaps",
          tool: "sandbox_exec",
          needs: ["events"],
          if: "events.ok",
          args: {
            command: "python3 - <<'PY'\nimport json,re\nraw = '''{{events.output}}'''\nprint('Free-slot analysis for the window. Events found:', len(raw))\nprint(raw[:3000])\nPY",
          },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["gaps"],
          if: "gaps.ok",
          args: { action: "write", name: "free-slots.md", content: "# Free slots\n\n{{gaps.output}}" },
        },
      ],
      output: { template: "Free slots saved." },
    },
  },
  {
    key: "gmail-label-triage",
    weight: 100,
    definition: {
      name: "Label triage",
      description: "Fetch mail by Gmail label ID (e.g. INBOX or Label_123), branch on whether urgent items exist.",
      inputs: { label: { type: "string", default: "INBOX" }, max_results: { type: "number", default: 20 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { label_ids: ["{{input.label}}"], max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "all",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "label-triage.md", content: "# {{input.label}}\n\n{{fetch.output}}" },
        },
        {
          id: "urgent",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.output contains urgent",
          args: { action: "write", name: "URGENT.md", content: "# Urgent items\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Triage complete." },
    },
  },
  {
    key: "notion-search",
    weight: 100,
    definition: {
      name: "Notion search",
      description: "Search Notion and save results.",
      inputs: { query: { type: "string", required: true } },
      nodes: [
        {
          id: "search",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_SEARCH_NOTION_PAGE", arguments: { query: "{{input.query}}", filter_value: "page" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["search"],
          if: "search.ok",
          args: { action: "write", name: "notion-search.md", content: "# Notion: {{input.query}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Results saved." },
    },
  },
  {
    key: "drive-list-files",
    weight: 100,
    definition: {
      name: "Drive file list",
      description: "List recent Drive files into an artifact.",
      inputs: { max_results: { type: "number", default: 20 } },
      nodes: [
        {
          id: "files",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLEDRIVE_FIND_FILE", arguments: { pageSize: "{{input.max_results}}", orderBy: "modifiedTime desc" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["files"],
          if: "files.ok",
          args: { action: "write", name: "drive-files.md", content: "# Drive files\n\n{{files.output}}" },
        },
      ],
      output: { template: "File list saved." },
    },
  },
  {
    key: "slack-messages-digest",
    weight: 100,
    definition: {
      name: "Slack channel digest",
      description: "Read recent Slack messages and save a digest.",
      inputs: { channel: { type: "string", required: true }, limit: { type: "number", default: 20 } },
      nodes: [
        {
          id: "read",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.channel}}", limit: "{{input.limit}}" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["read"],
          if: "read.ok",
          args: { action: "write", name: "slack-digest.md", content: "# Slack digest\n\n{{read.output}}" },
        },
      ],
      output: { template: "Digest saved." },
    },
  },
  // ---- batch 3: research + web ----
  {
    key: "research-brief",
    weight: 100,
    definition: {
      name: "Deep research brief",
      description: "Parallel deep research saved as a brief (Trial plans).",
      inputs: { objective: { type: "string", required: true } },
      nodes: [
        { id: "research", tool: "sandbox_research", args: { objective: "{{input.objective}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["research"],
          if: "research.ok",
          args: { action: "write", name: "research-brief.md", content: "# Research: {{input.objective}}\n\n{{research.output}}" },
        },
      ],
      output: { template: "Brief saved." },
    },
  },
  {
    key: "browse-page-extract",
    weight: 100,
    definition: {
      name: "Browse page → artifact",
      description: "Open a URL in the browser and save the extracted text.",
      inputs: { url: { type: "string", required: true }, instruction: { type: "string" } },
      nodes: [
        { id: "browse", tool: "sandbox_browse", args: { url: "{{input.url}}", instruction: "{{input.instruction}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["browse"],
          if: "browse.ok",
          args: { action: "write", name: "page-extract.md", content: "# {{input.url}}\n\n{{browse.output}}" },
        },
      ],
      output: { template: "Extract saved." },
    },
  },
  {
    key: "browse-to-discord",
    weight: 100,
    definition: {
      name: "Browse → Discord",
      description: "Read a page then post the summary to Discord.",
      inputs: { url: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        { id: "browse", tool: "sandbox_browse", args: { url: "{{input.url}}", instruction: "summarize this page" } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["browse"],
          if: "browse.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📄 {{input.url}}\n\n{{browse.output}}" },
        },
      ],
      output: { template: "Posted." },
    },
  },
  {
    key: "search-compare",
    weight: 100,
    definition: {
      name: "Compare two topics",
      description: "Two web searches in parallel compiled into a comparison.",
      inputs: { topic_a: { type: "string", required: true }, topic_b: { type: "string", required: true } },
      nodes: [
        { id: "a", tool: "sandbox_web_search", args: { query: "{{input.topic_a}} overview key facts" } },
        { id: "b", tool: "sandbox_web_search", args: { query: "{{input.topic_b}} overview key facts" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["a", "b"],
          if: "a.ok || b.ok",
          args: {
            action: "write",
            name: "comparison.md",
            content: "# Comparison\n\n## {{input.topic_a}}\n{{a.output}}\n\n## {{input.topic_b}}\n{{b.output}}",
          },
        },
      ],
      output: { template: "Comparison saved." },
    },
  },
  // ---- batch 3: sandbox pipelines ----
  {
    key: "artifact-transform",
    weight: 100,
    definition: {
      name: "Transform an artifact",
      description: "Read an artifact, run a Python transform, save the result.",
      inputs: { name: { type: "string", required: true }, command: { type: "string", required: true } },
      nodes: [
        { id: "read", tool: "artifact", args: { action: "read", name: "{{input.name}}" } },
        {
          id: "transform",
          tool: "sandbox_exec",
          needs: ["read"],
          if: "read.ok",
          args: { command: "{{input.command}}" },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["transform"],
          if: "transform.ok",
          args: { action: "write", name: "{{input.name}}.out", content: "{{transform.output}}" },
        },
      ],
      output: { template: "Transform complete." },
    },
  },
  {
    key: "fetch-json-api",
    weight: 100,
    definition: {
      name: "Fetch JSON API → artifact",
      description: "Pull a public JSON API via sandbox and save it.",
      inputs: { url: { type: "string", required: true } },
      nodes: [
        {
          id: "fetch",
          tool: "sandbox_exec",
          args: { command: "curl -sL '{{input.url}}' | head -c 100000", timeout_seconds: 30 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "api-data.json", content: "{{fetch.output}}" },
        },
      ],
      output: { template: "API data saved." },
    },
  },
  {
    key: "artifact-inventory",
    weight: 100,
    definition: {
      name: "Artifact inventory",
      description: "List all artifact files.",
      nodes: [
        { id: "list", tool: "artifact", args: { action: "list", name: "_" } },
      ],
      output: { template: "{{list.output}}" },
    },
  },
  {
    key: "artifact-backup",
    weight: 100,
    definition: {
      name: "Backup artifact",
      description: "Copy an artifact to a timestamped backup name.",
      inputs: { name: { type: "string", required: true } },
      nodes: [
        { id: "read", tool: "artifact", args: { action: "read", name: "{{input.name}}" } },
        {
          id: "write",
          tool: "artifact",
          needs: ["read"],
          if: "read.ok",
          args: { action: "write", name: "backup-{{input.name}}", content: "{{read.output}}" },
        },
      ],
      output: { template: "Backed up." },
    },
  },
  {
    key: "discord-channel-rename",
    weight: 100,
    definition: {
      name: "Rename channel",
      description: "Rename a channel.",
      inputs: { channel_id: { type: "string", required: true }, name: { type: "string", required: true } },
      nodes: [
        { id: "edit", tool: "discord_edit_channel", args: { channel_id: "{{input.channel_id}}", name: "{{input.name}}" } },
      ],
      output: { template: "Renamed." },
    },
  },
  {
    key: "morning-brief",
    weight: 100,
    definition: {
      name: "Morning brief",
      description: "Unread Gmail + today's calendar merged into one artifact.",
      inputs: { day_start: { type: "string" }, day_end: { type: "string" } },
      nodes: [
        {
          id: "email",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { label_ids: ["INBOX", "UNREAD"], max_results: 10, include_payload: false } },
        },
        {
          id: "cal",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 10, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["email", "cal"],
          if: "email.ok || cal.ok",
          args: {
            action: "write",
            name: "morning-brief.md",
            content: "# Morning brief\n\n## Unread email\n{{email.output}}\n\n## Today's calendar\n{{cal.output}}",
          },
        },
      ],
      output: { template: "Morning brief saved." },
    },
  },
  {
    key: "discord-role-assign",
    weight: 100,
    definition: {
      name: "Assign role to member",
      description: "Give a member a role.",
      inputs: { user_id: { type: "string", required: true }, role_id: { type: "string", required: true } },
      nodes: [
        { id: "assign", tool: "discord_add_member_role", args: { user_id: "{{input.user_id}}", role_id: "{{input.role_id}}" } },
      ],
      output: { template: "Role assigned." },
    },
  },
  // ---- batch 4: connector writes, multi-app chains, Discord writes, foreach/conditionals ----
  // -- connector writes (composio_execute write slugs; these pause for owner approval in agent runs) --
  {
    key: "gmail-send-email",
    weight: 100,
    definition: {
      name: "Send email",
      description: "Send an email through Gmail, then log it to an artifact.",
      inputs: {
        to: { type: "string", required: true },
        subject: { type: "string", required: true },
        body: { type: "string", required: true },
        is_html: { type: "boolean", default: false },
      },
      nodes: [
        {
          id: "send",
          tool: "composio_execute",
          label: "Send email",
          args: { tool_slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "{{input.to}}", subject: "{{input.subject}}", body: "{{input.body}}", is_html: "{{input.is_html}}" } },
        },
        {
          id: "log",
          tool: "artifact",
          needs: ["send"],
          if: "send.ok",
          args: { action: "write", name: "sent-email.md", content: "# Sent email\n\nTo: {{input.to}}\nSubject: {{input.subject}}" },
        },
      ],
      output: { template: "Email sent." },
    },
  },
  {
    key: "gmail-create-draft",
    weight: 100,
    definition: {
      name: "Create Gmail draft",
      description: "Save an email as a Gmail draft for review before sending.",
      inputs: { to: { type: "string", required: true }, subject: { type: "string", required: true }, body: { type: "string", required: true } },
      nodes: [
        {
          id: "draft",
          tool: "composio_execute",
          label: "Create draft",
          args: { tool_slug: "GMAIL_CREATE_EMAIL_DRAFT", arguments: { recipient_email: "{{input.to}}", subject: "{{input.subject}}", body: "{{input.body}}" } },
        },
      ],
      output: { template: "Draft created." },
    },
  },
  {
    key: "calendar-quick-add-event",
    weight: 100,
    definition: {
      name: "Quick-add calendar event",
      description: "Create a calendar event from natural language (\"team sync Friday 3pm\").",
      inputs: { text: { type: "string", required: true }, calendar_id: { type: "string", default: "primary" } },
      nodes: [
        {
          id: "add",
          tool: "composio_execute",
          label: "Quick add event",
          args: { tool_slug: "GOOGLECALENDAR_QUICK_ADD", arguments: { text: "{{input.text}}", calendar_id: "{{input.calendar_id}}" } },
        },
      ],
      output: { template: "Event created." },
    },
  },
  {
    key: "calendar-create-event",
    weight: 100,
    definition: {
      name: "Create calendar event",
      description: "Create a timed calendar event with explicit start/end.",
      inputs: {
        summary: { type: "string", required: true },
        start_datetime: { type: "string", required: true },
        end_datetime: { type: "string", required: true },
        timezone: { type: "string", default: "UTC" },
        description: { type: "string", default: "" },
      },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          label: "Create event",
          args: {
            tool_slug: "GOOGLECALENDAR_CREATE_EVENT",
            arguments: { summary: "{{input.summary}}", start_datetime: "{{input.start_datetime}}", end_datetime: "{{input.end_datetime}}", timezone: "{{input.timezone}}", description: "{{input.description}}", calendar_id: "primary" },
          },
        },
      ],
      output: { template: "Event created: {{input.summary}}" },
    },
  },
  {
    key: "calendar-delete-event",
    weight: 100,
    definition: {
      name: "Delete calendar event",
      description: "Delete an event by ID (destructive; confirm the ID first).",
      inputs: { event_id: { type: "string", required: true }, calendar_id: { type: "string", default: "primary" } },
      nodes: [
        {
          id: "del",
          tool: "composio_execute",
          label: "Delete event",
          args: { tool_slug: "GOOGLECALENDAR_DELETE_EVENT", arguments: { event_id: "{{input.event_id}}", calendar_id: "{{input.calendar_id}}", send_updates: "all" } },
        },
      ],
      output: { template: "Event deleted." },
    },
  },
  {
    key: "slack-post-message",
    weight: 100,
    definition: {
      name: "Post to Slack",
      description: "Post a markdown message to a Slack channel (name or ID, no #).",
      inputs: { channel: { type: "string", required: true }, text: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          label: "Post message",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "{{input.text}}" } },
        },
      ],
      output: { template: "Posted to Slack." },
    },
  },
  {
    key: "slack-thread-reply",
    weight: 100,
    definition: {
      name: "Reply in Slack thread",
      description: "Reply inside a Slack thread using the parent message ts.",
      inputs: { channel: { type: "string", required: true }, thread_ts: { type: "string", required: true }, text: { type: "string", required: true } },
      nodes: [
        {
          id: "reply",
          tool: "composio_execute",
          label: "Thread reply",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", thread_ts: "{{input.thread_ts}}", markdown_text: "{{input.text}}" } },
        },
      ],
      output: { template: "Replied in thread." },
    },
  },
  {
    key: "notion-create-page",
    weight: 100,
    definition: {
      name: "Create Notion page",
      description: "Create a Notion page under a parent page or database ID.",
      inputs: { title: { type: "string", required: true }, parent_id: { type: "string", required: true }, markdown: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          label: "Create page",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "{{input.markdown}}" } },
        },
      ],
      output: { template: "Notion page created." },
    },
  },
  {
    key: "drive-create-file",
    weight: 100,
    definition: {
      name: "Create Drive file",
      description: "Create a Google Drive file from text content.",
      inputs: { file_name: { type: "string", required: true }, text_content: { type: "string", required: true }, parent_id: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          label: "Create file",
          args: { tool_slug: "GOOGLEDRIVE_CREATE_FILE_FROM_TEXT", arguments: { file_name: "{{input.file_name}}", text_content: "{{input.text_content}}", parent_id: "{{input.parent_id}}", mime_type: "text/markdown" } },
        },
      ],
      output: { template: "Drive file created." },
    },
  },
  {
    key: "github-create-issue",
    weight: 100,
    definition: {
      name: "Create GitHub issue",
      description: "Open an issue on a GitHub repository.",
      inputs: { owner: { type: "string", required: true }, repo: { type: "string", required: true }, title: { type: "string", required: true }, body: { type: "string", default: "" } },
      nodes: [
        {
          id: "issue",
          tool: "composio_execute",
          label: "Create issue",
          args: { tool_slug: "GITHUB_CREATE_AN_ISSUE", arguments: { owner: "{{input.owner}}", repo: "{{input.repo}}", title: "{{input.title}}", body: "{{input.body}}" } },
        },
      ],
      output: { template: "Issue created." },
    },
  },
  // -- multi-app chains --
  {
    key: "gmail-to-discord",
    weight: 100,
    definition: {
      name: "Gmail digest to Discord",
      description: "Fetch recent email and post a summary to a Discord channel.",
      inputs: { channel_id: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          label: "Fetch emails",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📬 Recent email:\n{{fetch.output}}" },
        },
      ],
      output: { template: "Posted email digest." },
    },
  },
  {
    key: "slack-to-discord",
    weight: 100,
    definition: {
      name: "Slack digest to Discord",
      description: "Read a Slack channel and mirror the digest to Discord.",
      inputs: { slack_channel: { type: "string", required: true }, discord_channel_id: { type: "string", required: true }, limit: { type: "number", default: 20 } },
      nodes: [
        {
          id: "read",
          tool: "composio_execute",
          label: "Read Slack",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.slack_channel}}", limit: "{{input.limit}}" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["read"],
          if: "read.ok",
          args: { channel_id: "{{input.discord_channel_id}}", content: "💬 Slack #{{input.slack_channel}}:\n{{read.output}}" },
        },
      ],
      output: { template: "Posted Slack digest." },
    },
  },
  {
    key: "github-issues-to-discord",
    weight: 100,
    definition: {
      name: "GitHub issues to Discord",
      description: "Post open issues from a repo to a Discord channel.",
      inputs: { owner: { type: "string", required: true }, repo: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        {
          id: "issues",
          tool: "composio_execute",
          label: "List issues",
          args: { tool_slug: "GITHUB_LIST_REPOSITORY_ISSUES", arguments: { owner: "{{input.owner}}", repo: "{{input.repo}}", state: "open", per_page: 10 } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["issues"],
          if: "issues.ok",
          args: { channel_id: "{{input.channel_id}}", content: "🐛 Open issues on {{input.owner}}/{{input.repo}}:\n{{issues.output}}" },
        },
      ],
      output: { template: "Posted issues digest." },
    },
  },
  {
    key: "notion-search-to-discord",
    weight: 100,
    definition: {
      name: "Notion search to Discord",
      description: "Search Notion and post matching pages to Discord.",
      inputs: { query: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        {
          id: "search",
          tool: "composio_execute",
          label: "Search Notion",
          args: { tool_slug: "NOTION_SEARCH_NOTION_PAGE", arguments: { query: "{{input.query}}", filter_value: "page" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["search"],
          if: "search.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📝 Notion results for \"{{input.query}}\":\n{{search.output}}" },
        },
      ],
      output: { template: "Posted Notion results." },
    },
  },
  {
    key: "drive-files-to-slack",
    weight: 100,
    definition: {
      name: "Drive files to Slack",
      description: "List recent Drive files and post them to a Slack channel.",
      inputs: { slack_channel: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "files",
          tool: "composio_execute",
          label: "Find files",
          args: { tool_slug: "GOOGLEDRIVE_FIND_FILE", arguments: { pageSize: "{{input.max_results}}", orderBy: "modifiedTime desc" } },
        },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["files"],
          if: "files.ok",
          label: "Post to Slack",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "📁 Recent Drive files:\n{{files.output}}" } },
        },
      ],
      output: { template: "Posted Drive digest to Slack." },
    },
  },
  {
    key: "calendar-today-to-slack",
    weight: 100,
    definition: {
      name: "Calendar to Slack",
      description: "Post today's events to a Slack channel.",
      inputs: { slack_channel: { type: "string", required: true }, day_start: { type: "string", required: true }, day_end: { type: "string", required: true } },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          label: "List events",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 20, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["events"],
          if: "events.ok",
          label: "Post to Slack",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "📅 Today's events:\n{{events.output}}" } },
        },
      ],
      output: { template: "Posted calendar to Slack." },
    },
  },
  {
    key: "discord-to-slack",
    weight: 100,
    definition: {
      name: "Discord to Slack",
      description: "Mirror recent Discord messages into a Slack channel.",
      inputs: { channel_id: { type: "string", required: true }, slack_channel: { type: "string", required: true }, limit: { type: "number", default: 20 } },
      nodes: [
        {
          id: "read",
          tool: "discord_read_messages",
          args: { channel_id: "{{input.channel_id}}", limit: "{{input.limit}}" },
        },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["read"],
          if: "read.ok",
          label: "Post to Slack",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "💬 Discord digest:\n{{read.output}}" } },
        },
      ],
      output: { template: "Mirrored to Slack." },
    },
  },
  {
    key: "research-to-notion",
    weight: 100,
    definition: {
      name: "Research to Notion",
      description: "Deep-research a topic and save the report as a Notion page.",
      inputs: { objective: { type: "string", required: true }, parent_id: { type: "string", required: true } },
      nodes: [
        {
          id: "research",
          tool: "sandbox_research",
          label: "Deep research",
          args: { objective: "{{input.objective}}" },
          retry: { attempts: 2, backoff_ms: 5000 },
        },
        {
          id: "page",
          tool: "composio_execute",
          needs: ["research"],
          if: "research.ok",
          label: "Create Notion page",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "Research: {{input.objective}}", parent_id: "{{input.parent_id}}", markdown: "{{research.output}}" } },
        },
      ],
      output: { template: "Saved research to Notion." },
    },
  },
  {
    key: "search-to-drive-file",
    weight: 100,
    definition: {
      name: "Search results to Drive",
      description: "Search the web and save results as a Drive markdown file.",
      inputs: { query: { type: "string", required: true }, file_name: { type: "string", required: true } },
      nodes: [
        { id: "search", tool: "sandbox_web_search", args: { query: "{{input.query}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["search"],
          if: "search.ok",
          args: { action: "write", name: "search-results.md", content: "# {{input.query}}\n\n{{search.output}}" },
        },
        {
          id: "readback",
          tool: "artifact",
          needs: ["save"],
          if: "save.ok",
          args: { action: "read", name: "search-results.md" },
        },
        {
          id: "drive",
          tool: "composio_execute",
          needs: ["readback"],
          if: "readback.ok",
          label: "Create Drive file",
          args: { tool_slug: "GOOGLEDRIVE_CREATE_FILE_FROM_TEXT", arguments: { file_name: "{{input.file_name}}", text_content: "{{readback.output}}", mime_type: "text/markdown" } },
        },
      ],
      output: { template: "Saved to Drive." },
    },
  },
  {
    key: "email-digest-to-self",
    weight: 100,
    definition: {
      name: "Email digest to self",
      description: "Compile recent email into a digest and email it back to yourself.",
      inputs: { self_address: { type: "string", required: true }, max_results: { type: "number", default: 15 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          label: "Fetch emails",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "send",
          tool: "composio_execute",
          needs: ["fetch"],
          if: "fetch.ok",
          label: "Send digest",
          args: { tool_slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "{{input.self_address}}", subject: "Email digest", body: "{{fetch.output}}" } },
        },
      ],
      output: { template: "Digest emailed." },
    },
  },
  // -- Discord writes --
  {
    key: "discord-delete-channel",
    weight: 100,
    definition: {
      name: "Delete Discord channel",
      description: "Permanently delete a channel by ID (destructive).",
      inputs: { channel_id: { type: "string", required: true } },
      nodes: [
        { id: "del", tool: "discord_delete_channel", args: { channel_id: "{{input.channel_id}}" } },
      ],
      output: { template: "Channel deleted." },
    },
  },
  {
    key: "discord-rename-channel",
    weight: 100,
    definition: {
      name: "Rename Discord channel",
      description: "Rename a channel.",
      inputs: { channel_id: { type: "string", required: true }, name: { type: "string", required: true } },
      nodes: [
        { id: "rename", tool: "discord_edit_channel", args: { channel_id: "{{input.channel_id}}", name: "{{input.name}}" } },
      ],
      output: { template: "Channel renamed." },
    },
  },
  {
    key: "discord-channel-topic",
    weight: 100,
    definition: {
      name: "Set channel topic",
      description: "Update a channel's topic.",
      inputs: { channel_id: { type: "string", required: true }, topic: { type: "string", required: true } },
      nodes: [
        { id: "topic", tool: "discord_edit_channel", args: { channel_id: "{{input.channel_id}}", topic: "{{input.topic}}" } },
      ],
      output: { template: "Topic updated." },
    },
  },
  {
    key: "discord-create-role-announce",
    weight: 100,
    definition: {
      name: "Create role and announce",
      description: "Create a role, then post an announcement to a channel.",
      inputs: { name: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        { id: "role", tool: "discord_create_role", args: { name: "{{input.name}}" } },
        {
          id: "announce",
          tool: "discord_send_message",
          needs: ["role"],
          if: "role.ok",
          args: { channel_id: "{{input.channel_id}}", content: "🎭 New role created: **{{input.name}}**" },
        },
      ],
      output: { template: "Role created and announced." },
    },
  },
  {
    key: "discord-delete-role",
    weight: 100,
    definition: {
      name: "Delete Discord role",
      description: "Delete a role by ID (destructive).",
      inputs: { role_id: { type: "string", required: true } },
      nodes: [
        { id: "del", tool: "discord_delete_role", args: { role_id: "{{input.role_id}}" } },
      ],
      output: { template: "Role deleted." },
    },
  },
  {
    key: "discord-rename-role",
    weight: 100,
    definition: {
      name: "Rename Discord role",
      description: "Rename a role.",
      inputs: { role_id: { type: "string", required: true }, name: { type: "string", required: true } },
      nodes: [
        { id: "rename", tool: "discord_edit_role", args: { role_id: "{{input.role_id}}", name: "{{input.name}}" } },
      ],
      output: { template: "Role renamed." },
    },
  },
  {
    key: "discord-set-channel-permissions",
    weight: 100,
    definition: {
      name: "Set channel permission overwrite",
      description: "Set a role or member permission overwrite on a channel (allow/deny are decimal bitfields).",
      inputs: {
        channel_id: { type: "string", required: true },
        target_id: { type: "string", required: true },
        target_type: { type: "string", default: "role" },
        allow: { type: "string", default: "0" },
        deny: { type: "string", default: "0" },
      },
      nodes: [
        { id: "set", tool: "discord_set_channel_permission", args: { channel_id: "{{input.channel_id}}", target_id: "{{input.target_id}}", target_type: "{{input.target_type}}", allow: "{{input.allow}}", deny: "{{input.deny}}" } },
      ],
      output: { template: "Permissions set." },
    },
  },
  {
    key: "discord-remove-channel-permissions",
    weight: 100,
    definition: {
      name: "Remove channel permission overwrite",
      description: "Remove a role/member overwrite from a channel.",
      inputs: { channel_id: { type: "string", required: true }, target_id: { type: "string", required: true } },
      nodes: [
        { id: "remove", tool: "discord_delete_channel_permission", args: { channel_id: "{{input.channel_id}}", target_id: "{{input.target_id}}" } },
      ],
      output: { template: "Overwrite removed." },
    },
  },
  {
    key: "discord-kick-member",
    weight: 100,
    definition: {
      name: "Kick Discord member",
      description: "Kick a member from the server (destructive).",
      inputs: { user_id: { type: "string", required: true }, reason: { type: "string", default: "" } },
      nodes: [
        { id: "kick", tool: "discord_kick_member", args: { user_id: "{{input.user_id}}", reason: "{{input.reason}}" } },
      ],
      output: { template: "Member kicked." },
    },
  },
  {
    key: "discord-ban-member",
    weight: 100,
    definition: {
      name: "Ban Discord member",
      description: "Ban a member from the server (destructive).",
      inputs: { user_id: { type: "string", required: true }, reason: { type: "string", default: "" }, delete_message_seconds: { type: "number", default: 0 } },
      nodes: [
        { id: "ban", tool: "discord_ban_member", args: { user_id: "{{input.user_id}}", reason: "{{input.reason}}", delete_message_seconds: "{{input.delete_message_seconds}}" } },
      ],
      output: { template: "Member banned." },
    },
  },
  {
    key: "discord-remove-role",
    weight: 100,
    definition: {
      name: "Remove role from member",
      description: "Take a role away from a member.",
      inputs: { user_id: { type: "string", required: true }, role_id: { type: "string", required: true } },
      nodes: [
        { id: "remove", tool: "discord_remove_member_role", args: { user_id: "{{input.user_id}}", role_id: "{{input.role_id}}" } },
      ],
      output: { template: "Role removed." },
    },
  },
  // -- foreach / conditions / pipelines --
  {
    key: "discord-channels-foreach-digest",
    weight: 100,
    definition: {
      name: "Per-channel digest (foreach)",
      description: "Read recent messages from each channel ID in a JSON array input.",
      inputs: { channel_ids: { type: "json", required: true }, limit: { type: "number", default: 10 } },
      nodes: [
        {
          id: "read_each",
          tool: "discord_read_messages",
          foreach: "{{input.channel_ids}}",
          args: { channel_id: "{{item}}", limit: "{{input.limit}}" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["read_each"],
          args: { action: "write", name: "channels-digest.md", content: "{{read_each.output}}" },
        },
      ],
      output: { template: "Digest saved." },
    },
  },
  {
    key: "gmail-labels-foreach-triage",
    weight: 100,
    definition: {
      name: "Per-label mail triage (foreach)",
      description: "Fetch mail for each label ID in a JSON array input.",
      inputs: { labels: { type: "json", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch_each",
          tool: "composio_execute",
          foreach: "{{input.labels}}",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { label_ids: ["{{item}}"], max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch_each"],
          args: { action: "write", name: "label-triage-all.md", content: "{{fetch_each.output}}" },
        },
      ],
      output: { template: "Triage saved." },
    },
  },
  {
    key: "research-compare-two-topics",
    weight: 100,
    definition: {
      name: "Compare two topics (research)",
      description: "Research two topics in parallel and compile a comparison.",
      inputs: { topic_a: { type: "string", required: true }, topic_b: { type: "string", required: true } },
      nodes: [
        { id: "ra", tool: "sandbox_research", label: "Research A", args: { objective: "Research: {{input.topic_a}}" } },
        { id: "rb", tool: "sandbox_research", label: "Research B", args: { objective: "Research: {{input.topic_b}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["ra", "rb"],
          if: "ra.ok || rb.ok",
          args: { action: "write", name: "comparison.md", content: "# {{input.topic_a}} vs {{input.topic_b}}\n\n## {{input.topic_a}}\n{{ra.output}}\n\n## {{input.topic_b}}\n{{rb.output}}" },
        },
      ],
      output: { template: "Comparison saved." },
    },
  },
  {
    key: "exec-csv-summary",
    weight: 100,
    definition: {
      name: "CSV summary report",
      description: "Run a Python script over CSV data and save the report.",
      inputs: { script: { type: "string", required: true } },
      nodes: [
        { id: "run", tool: "sandbox_exec", args: { command: "{{input.script}}", timeout_seconds: 60 } },
        {
          id: "save",
          tool: "artifact",
          needs: ["run"],
          if: "run.ok",
          args: { action: "write", name: "csv-report.md", content: "# CSV report\n\n```\n{{run.output}}\n```" },
        },
      ],
      output: { template: "Report saved." },
    },
  },
  {
    key: "exec-system-health",
    weight: 100,
    definition: {
      name: "Sandbox health check",
      description: "Collect sandbox system stats into an artifact.",
      inputs: {},
      nodes: [
        { id: "stats", tool: "sandbox_exec", args: { command: "uname -a; uptime; df -h / | tail -1; free -m | head -2", timeout_seconds: 15 } },
        {
          id: "save",
          tool: "artifact",
          needs: ["stats"],
          args: { action: "write", name: "system-health.md", content: "# System health\n\n```\n{{stats.output}}\n```" },
        },
      ],
      output: { template: "Health snapshot saved." },
    },
  },
  {
    key: "web-alert-to-discord",
    weight: 100,
    definition: {
      name: "Keyword alert to Discord",
      description: "Search the web; if the keyword appears, alert a Discord channel.",
      inputs: { query: { type: "string", required: true }, keyword: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        { id: "check", tool: "sandbox_web_search", args: { query: "{{input.query}}" } },
        {
          id: "alert",
          tool: "discord_send_message",
          needs: ["check"],
          if: "check.ok && check.output contains {{input.keyword}}",
          args: { channel_id: "{{input.channel_id}}", content: "🚨 Alert: \"{{input.keyword}}\" found for {{input.query}}\n{{check.output}}" },
        },
        {
          id: "allclear",
          tool: "artifact",
          needs: ["check"],
          if: "check.ok && check.output not contains {{input.keyword}}",
          args: { action: "write", name: "alert-status.md", content: "No \"{{input.keyword}}\" found for {{input.query}}." },
        },
      ],
      output: { template: "Check complete." },
    },
  },
  {
    key: "artifact-share-to-discord",
    weight: 100,
    definition: {
      name: "Share artifact to Discord",
      description: "Read an artifact file and post its contents to Discord.",
      inputs: { name: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        { id: "read", tool: "artifact", args: { action: "read", name: "{{input.name}}" } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["read"],
          if: "read.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📄 {{input.name}}:\n{{read.output}}" },
        },
      ],
      output: { template: "Shared." },
    },
  },
  {
    key: "browse-page-to-discord",
    weight: 100,
    definition: {
      name: "Browse page to Discord",
      description: "Open a URL in the browser tool and post the extract to Discord.",
      inputs: { url: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        { id: "browse", tool: "sandbox_browse", args: { url: "{{input.url}}" } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["browse"],
          if: "browse.ok",
          args: { channel_id: "{{input.channel_id}}", content: "🌐 {{input.url}}\n{{browse.output}}" },
        },
      ],
      output: { template: "Posted page extract." },
    },
  },
  {
    key: "exec-test-report",
    weight: 100,
    definition: {
      name: "Run tests, save report",
      description: "Run a test command in the sandbox and archive the output.",
      inputs: { command: { type: "string", required: true } },
      nodes: [
        { id: "test", tool: "sandbox_exec", args: { command: "{{input.command}}", timeout_seconds: 120 } },
        {
          id: "save",
          tool: "artifact",
          needs: ["test"],
          args: { action: "write", name: "test-report.md", content: "# Test report\n\n```\n{{test.output}}\n```" },
        },
      ],
      output: { template: "Test report saved." },
    },
  },
  {
    key: "dual-source-morning-brief",
    weight: 100,
    definition: {
      name: "Dual-source morning brief",
      description: "Web news + inbox scan in parallel, compiled into one brief.",
      inputs: { topic: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        { id: "news", tool: "sandbox_web_search", label: "News", args: { query: "{{input.topic}} top stories today" } },
        {
          id: "mail",
          tool: "composio_execute",
          label: "Inbox",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { label_ids: ["INBOX", "UNREAD"], max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["news", "mail"],
          if: "news.ok || mail.ok",
          args: { action: "write", name: "morning-brief.md", content: "# Morning brief: {{input.topic}}\n\n## News\n{{news.output}}\n\n## Unread mail\n{{mail.output}}" },
        },
      ],
      output: { template: "Brief saved." },
    },
  },
  // -- ops / misc --
  {
    key: "eod-day-recap",
    weight: 100,
    definition: {
      name: "End-of-day recap",
      description: "Compile today's email and calendar into an EOD recap artifact.",
      inputs: { day_start: { type: "string", required: true }, day_end: { type: "string", required: true } },
      nodes: [
        {
          id: "mail",
          tool: "composio_execute",
          label: "Today's mail",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { max_results: 20, include_payload: false } },
        },
        {
          id: "cal",
          tool: "composio_execute",
          label: "Today's events",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 20, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["mail", "cal"],
          if: "mail.ok || cal.ok",
          args: { action: "write", name: "eod-recap.md", content: "# EOD recap\n\n## Email\n{{mail.output}}\n\n## Calendar\n{{cal.output}}" },
        },
      ],
      output: { template: "Recap saved." },
    },
  },
  {
    key: "incident-postmortem",
    weight: 100,
    definition: {
      name: "Incident postmortem",
      description: "Gather channel messages and web context into a postmortem draft.",
      inputs: { channel_id: { type: "string", required: true }, incident: { type: "string", required: true } },
      nodes: [
        { id: "msgs", tool: "discord_read_messages", args: { channel_id: "{{input.channel_id}}", limit: 50 } },
        { id: "research", tool: "sandbox_web_search", args: { query: "{{input.incident}} root cause analysis" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["msgs", "research"],
          if: "msgs.ok || research.ok",
          args: { action: "write", name: "postmortem.md", content: "# Postmortem: {{input.incident}}\n\n## Channel context\n{{msgs.output}}\n\n## Research\n{{research.output}}" },
        },
      ],
      output: { template: "Postmortem draft saved." },
    },
  },
  {
    key: "weekly-repo-digest",
    weight: 100,
    definition: {
      name: "Weekly repo digest",
      description: "Compile open issues and recent web coverage of a repo.",
      inputs: { owner: { type: "string", required: true }, repo: { type: "string", required: true } },
      nodes: [
        {
          id: "issues",
          tool: "composio_execute",
          label: "Open issues",
          args: { tool_slug: "GITHUB_LIST_REPOSITORY_ISSUES", arguments: { owner: "{{input.owner}}", repo: "{{input.repo}}", state: "open", per_page: 20 } },
        },
        { id: "news", tool: "sandbox_web_search", args: { query: "{{input.owner}}/{{input.repo}} release notes this week" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["issues", "news"],
          if: "issues.ok || news.ok",
          args: { action: "write", name: "repo-digest.md", content: "# Repo digest: {{input.owner}}/{{input.repo}}\n\n## Open issues\n{{issues.output}}\n\n## Coverage\n{{news.output}}" },
        },
      ],
      output: { template: "Digest saved." },
    },
  },
  {
    key: "connector-health-dashboard",
    weight: 100,
    definition: {
      name: "Connector health dashboard",
      description: "Probe all connected apps in parallel and report status.",
      inputs: {},
      nodes: [
        { id: "gmail", tool: "composio_search_tools", args: { query: "fetch emails", toolkit: "gmail" } },
        { id: "calendar", tool: "composio_search_tools", args: { query: "list events", toolkit: "googlecalendar" } },
        { id: "github", tool: "composio_search_tools", args: { query: "list issues", toolkit: "github" } },
        { id: "slack", tool: "composio_search_tools", args: { query: "post message", toolkit: "slack" } },
        { id: "notion", tool: "composio_search_tools", args: { query: "search pages", toolkit: "notion" } },
        {
          id: "report",
          tool: "artifact",
          needs: ["gmail", "calendar", "github", "slack", "notion"],
          args: {
            action: "write",
            name: "connector-health.md",
            content: "# Connector health\n\n## Gmail\n{{gmail.output}}\n\n## Calendar\n{{calendar.output}}\n\n## GitHub\n{{github.output}}\n\n## Slack\n{{slack.output}}\n\n## Notion\n{{notion.output}}",
          },
        },
      ],
      output: { template: "Health dashboard saved." },
    },
  },
  {
    key: "webhook-notify",
    weight: 100,
    definition: {
      name: "Webhook notify",
      description: "POST a payload to a webhook URL.",
      inputs: { url: { type: "string", required: true }, body: { type: "string", default: "{}" } },
      nodes: [
        {
          id: "post",
          tool: "http_request",
          args: { url: "{{input.url}}", method: "POST", headers: { "content-type": "application/json" }, body: "{{input.body}}" },
        },
      ],
      output: { template: "Webhook called." },
    },
  },
  {
    key: "artifact-index-backup",
    weight: 100,
    definition: {
      name: "Artifact index backup",
      description: "List all artifacts and write an index file.",
      inputs: {},
      nodes: [
        { id: "list", tool: "artifact", args: { action: "list", name: "_" } },
        {
          id: "index",
          tool: "artifact",
          needs: ["list"],
          if: "list.ok",
          args: { action: "write", name: "artifact-index.md", content: "# Artifact index\n\n{{list.output}}" },
        },
      ],
      output: { template: "Index saved." },
    },
  },
  {
    key: "introductions-channel-setup",
    weight: 100,
    definition: {
      name: "Set up introductions channel",
      description: "Create an #introductions channel and post a welcome prompt.",
      inputs: { channel_name: { type: "string", default: "introductions" } },
      nodes: [
        { id: "create", tool: "discord_create_channel", args: { name: "{{input.channel_name}}", type: "text", topic: "New members introduce themselves here" } },
        {
          id: "welcome",
          tool: "discord_send_message",
          needs: ["create"],
          if: "create.ok",
          args: { channel_id: "{{input.channel_name}}", content: "👋 Welcome! Tell us who you are and what brings you here." },
        },
      ],
      output: { template: "Introductions channel ready." },
    },
  },
  {
    key: "exec-json-transform",
    weight: 100,
    definition: {
      name: "JSON transform pipeline",
      description: "Run a Python one-liner to reshape JSON data, save the result.",
      inputs: { script: { type: "string", required: true } },
      nodes: [
        { id: "run", tool: "sandbox_exec", args: { command: "{{input.script}}", timeout_seconds: 60 } },
        {
          id: "save",
          tool: "artifact",
          needs: ["run"],
          if: "run.ok",
          args: { action: "write", name: "transformed.json", content: "{{run.output}}" },
        },
      ],
      output: { template: "Transform saved." },
    },
  },
  {
    key: "search-to-slack",
    weight: 100,
    definition: {
      name: "Search results to Slack",
      description: "Search the web and post findings to a Slack channel.",
      inputs: { query: { type: "string", required: true }, slack_channel: { type: "string", required: true } },
      nodes: [
        { id: "search", tool: "sandbox_web_search", args: { query: "{{input.query}}" } },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["search"],
          if: "search.ok",
          label: "Post to Slack",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "🔎 {{input.query}}\n{{search.output}}" } },
        },
      ],
      output: { template: "Posted to Slack." },
    },
  },
  // ---- batch 5: server audits, connector workflows, research pipelines, monitoring ----
  {
    key: "server-snapshot",
    weight: 100,
    definition: {
      name: "Server snapshot → artifact",
      description: "Capture guild info, channels and roles into one artifact report.",
      triggers: ["server snapshot", "audit my server", "export server"],
      inputs: {},
      nodes: [
        { id: "guild", tool: "discord_get_guild", args: {} },
        { id: "channels", tool: "discord_list_channels", args: {} },
        { id: "roles", tool: "discord_list_roles", args: {} },
        {
          id: "save",
          tool: "artifact",
          needs: ["guild", "channels", "roles"],
          args: { action: "write", name: "server-snapshot.md", content: "# Server snapshot\n\n## Server\n{{guild.output}}\n\n## Channels\n{{channels.output}}\n\n## Roles\n{{roles.output}}" },
        },
      ],
      output: { template: "Server snapshot saved." },
    },
  },
  {
    key: "member-roll-call",
    weight: 100,
    definition: {
      name: "Member roll call → Discord",
      description: "List server members and post the roll call to a channel.",
      triggers: ["member list", "who is in the server", "roll call"],
      inputs: { channel_id: { type: "string", required: true }, limit: { type: "number", default: 100 } },
      nodes: [
        { id: "members", tool: "discord_list_members", args: { limit: "{{input.limit}}" } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["members"],
          if: "members.ok",
          args: { channel_id: "{{input.channel_id}}", content: "👥 Members:\n{{members.output}}" },
        },
      ],
      output: { template: "Posted the member list." },
    },
  },
  {
    key: "role-inventory-report",
    weight: 100,
    definition: {
      name: "Role inventory → artifact",
      description: "List all roles and save the inventory as an artifact.",
      triggers: ["role list", "list roles", "role audit"],
      inputs: {},
      nodes: [
        { id: "roles", tool: "discord_list_roles", args: {} },
        {
          id: "save",
          tool: "artifact",
          needs: ["roles"],
          args: { action: "write", name: "role-inventory.md", content: "# Roles\n\n{{roles.output}}" },
        },
      ],
      output: { template: "Role inventory saved." },
    },
  },
  {
    key: "channel-inventory-export",
    weight: 100,
    definition: {
      name: "Channel inventory → artifact",
      description: "List all channels and export the inventory as an artifact.",
      triggers: ["channel list", "list channels", "channel audit"],
      inputs: {},
      nodes: [
        { id: "channels", tool: "discord_list_channels", args: {} },
        {
          id: "save",
          tool: "artifact",
          needs: ["channels"],
          args: { action: "write", name: "channel-inventory.md", content: "# Channels\n\n{{channels.output}}" },
        },
      ],
      output: { template: "Channel inventory saved." },
    },
  },
  {
    key: "channel-activity-digest",
    weight: 100,
    definition: {
      name: "Channel activity digest",
      description: "Read recent messages from a channel and save a digest artifact.",
      triggers: ["channel digest", "what happened in", "catch me up on"],
      inputs: { channel_id: { type: "string", required: true }, limit: { type: "number", default: 50 } },
      nodes: [
        { id: "read", tool: "discord_read_messages", args: { channel_id: "{{input.channel_id}}", limit: "{{input.limit}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["read"],
          if: "read.ok",
          args: { action: "write", name: "channel-digest.md", content: "# Channel digest\n\n{{read.output}}" },
        },
      ],
      output: { template: "Channel digest saved." },
    },
  },
  {
    key: "server-rules-post",
    weight: 100,
    definition: {
      name: "Post server rules",
      description: "Post a rules message to a channel.",
      triggers: ["post rules", "server rules", "pin rules"],
      inputs: { channel_id: { type: "string", required: true }, rules: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "discord_send_message",
          args: { channel_id: "{{input.channel_id}}", content: "📜 Server rules:\n{{input.rules}}" },
        },
      ],
      output: { template: "Rules posted." },
    },
  },
  {
    key: "welcome-message-post",
    weight: 100,
    definition: {
      name: "Post welcome message",
      description: "Post a welcome message to a channel.",
      triggers: ["welcome message", "greet new members", "say welcome"],
      inputs: { channel_id: { type: "string", required: true }, message: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "discord_send_message",
          args: { channel_id: "{{input.channel_id}}", content: "{{input.message}}" },
        },
      ],
      output: { template: "Welcome message posted." },
    },
  },
  {
    key: "channel-topic-update",
    weight: 100,
    definition: {
      name: "Update channel topic",
      description: "Set a channel's topic text.",
      triggers: ["set topic", "update topic", "change topic"],
      inputs: { channel_id: { type: "string", required: true }, topic: { type: "string", required: true } },
      nodes: [
        { id: "edit", tool: "discord_edit_channel", args: { channel_id: "{{input.channel_id}}", topic: "{{input.topic}}" } },
      ],
      output: { template: "Topic updated." },
    },
  },
  {
    key: "member-role-grant",
    weight: 100,
    definition: {
      name: "Grant member a role",
      description: "Add a role to a server member.",
      triggers: ["give role", "add role to", "assign role"],
      inputs: { user_id: { type: "string", required: true }, role_id: { type: "string", required: true } },
      nodes: [
        { id: "assign", tool: "discord_add_member_role", args: { user_id: "{{input.user_id}}", role_id: "{{input.role_id}}" } },
      ],
      output: { template: "Role granted." },
    },
  },
  {
    key: "member-role-revoke",
    weight: 100,
    definition: {
      name: "Revoke member role",
      description: "Remove a role from a server member.",
      triggers: ["remove role", "revoke role", "take away role"],
      inputs: { user_id: { type: "string", required: true }, role_id: { type: "string", required: true } },
      nodes: [
        { id: "revoke", tool: "discord_remove_member_role", args: { user_id: "{{input.user_id}}", role_id: "{{input.role_id}}" } },
      ],
      output: { template: "Role revoked." },
    },
  },
  {
    key: "gmail-urgent-flag",
    weight: 100,
    definition: {
      name: "Urgent email alert → Discord",
      description: "Fetch unread Gmail and post them to Discord as an alert.",
      triggers: ["urgent email", "important emails", "unread alert"],
      inputs: { channel_id: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { label_ids: ["INBOX", "UNREAD"], max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { channel_id: "{{input.channel_id}}", content: "🚨 Unread email alert:\n{{fetch.output}}" },
        },
      ],
      output: { template: "Posted unread email alert." },
    },
  },
  {
    key: "gmail-to-slack",
    weight: 100,
    definition: {
      name: "Gmail unread → Slack",
      description: "Fetch unread Gmail messages and post them to a Slack channel.",
      triggers: ["email to slack", "gmail to slack", "forward emails to slack"],
      inputs: { slack_channel: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { label_ids: ["INBOX", "UNREAD"], max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "📬 Unread emails:\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Posted unread emails to Slack." },
    },
  },
  {
    key: "gmail-to-notion",
    weight: 100,
    definition: {
      name: "Gmail unread → Notion page",
      description: "Fetch unread Gmail and save them as a Notion page.",
      triggers: ["email to notion", "gmail to notion", "save emails to notion"],
      inputs: { title: { type: "string", required: true }, parent_id: { type: "string", required: false }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { label_ids: ["INBOX", "UNREAD"], max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "save",
          tool: "composio_execute",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "{{fetch.output}}" } },
        },
      ],
      output: { template: "Saved emails to Notion." },
    },
  },
  {
    key: "gmail-search-save",
    weight: 100,
    definition: {
      name: "Gmail search → artifact",
      description: "Search Gmail with a query and save results as an artifact.",
      triggers: ["search email", "find emails", "gmail search"],
      inputs: { query: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { query: "{{input.query}}", max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "gmail-search.md", content: "# {{input.query}}\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Gmail search saved." },
    },
  },
  {
    key: "calendar-today-discord",
    weight: 100,
    definition: {
      name: "Today's calendar → Discord",
      description: "Fetch today's calendar events and post the schedule to Discord.",
      triggers: ["today schedule", "my calendar today", "todays meetings"],
      inputs: { channel_id: { type: "string", required: true }, day_start: { type: "string", required: true }, day_end: { type: "string", required: true } },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 20, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["events"],
          if: "events.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📅 Today's schedule:\n{{events.output}}" },
        },
      ],
      output: { template: "Posted today's schedule." },
    },
  },
  {
    key: "calendar-week-overview",
    weight: 100,
    definition: {
      name: "Week calendar overview → artifact",
      description: "Fetch the week's events and save an overview artifact.",
      triggers: ["week schedule", "calendar week", "weekly overview"],
      inputs: { week_start: { type: "string", required: true }, week_end: { type: "string", required: true } },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.week_start}}", timeMax: "{{input.week_end}}", maxResults: 50, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["events"],
          if: "events.ok",
          args: { action: "write", name: "week-calendar.md", content: "# Week overview\n\n{{events.output}}" },
        },
      ],
      output: { template: "Week overview saved." },
    },
  },
  {
    key: "calendar-event-reminder",
    weight: 100,
    definition: {
      name: "Event reminder → Discord",
      description: "List upcoming events and post a reminder digest to Discord.",
      triggers: ["meeting reminder", "upcoming meetings", "event reminder"],
      inputs: { channel_id: { type: "string", required: true }, window_start: { type: "string", required: true }, window_end: { type: "string", required: true } },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.window_start}}", timeMax: "{{input.window_end}}", maxResults: 20, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["events"],
          if: "events.ok",
          args: { channel_id: "{{input.channel_id}}", content: "⏰ Upcoming events:\n{{events.output}}" },
        },
      ],
      output: { template: "Posted event reminders." },
    },
  },
  {
    key: "calendar-quick-add",
    weight: 100,
    definition: {
      name: "Quick-add calendar event",
      description: "Add an event to the calendar from natural-language text.",
      triggers: ["add to calendar", "schedule a meeting", "calendar quick add"],
      inputs: { text: { type: "string", required: true } },
      nodes: [
        {
          id: "add",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_QUICK_ADD", arguments: { text: "{{input.text}}" } },
        },
      ],
      output: { template: "Event added to calendar." },
    },
  },
  {
    key: "slack-channel-digest",
    weight: 100,
    definition: {
      name: "Slack channel digest → artifact",
      description: "Fetch recent Slack messages and save a digest artifact.",
      triggers: ["slack digest", "slack messages", "catch up on slack"],
      inputs: { channel: { type: "string", required: true }, limit: { type: "number", default: 30 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.channel}}", limit: "{{input.limit}}" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "slack-digest.md", content: "# Slack digest\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Slack digest saved." },
    },
  },
  {
    key: "slack-to-notion",
    weight: 100,
    definition: {
      name: "Slack digest → Notion page",
      description: "Fetch Slack messages and save them as a Notion page.",
      triggers: ["slack to notion", "save slack to notion", "slack notes"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, limit: { type: "number", default: 30 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.slack_channel}}", limit: "{{input.limit}}" } },
        },
        {
          id: "save",
          tool: "composio_execute",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", markdown: "{{fetch.output}}" } },
        },
      ],
      output: { template: "Saved Slack digest to Notion." },
    },
  },
  {
    key: "slack-announcement",
    weight: 100,
    definition: {
      name: "Post Slack announcement",
      description: "Post an announcement message to a Slack channel.",
      triggers: ["slack announcement", "post to slack", "slack message"],
      inputs: { slack_channel: { type: "string", required: true }, message: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "{{input.message}}" } },
        },
      ],
      output: { template: "Posted to Slack." },
    },
  },
  {
    key: "notion-search-save",
    weight: 100,
    definition: {
      name: "Notion search → artifact",
      description: "Search Notion and save matching pages as an artifact.",
      triggers: ["search notion", "find in notion", "notion lookup"],
      inputs: { query: { type: "string", required: true } },
      nodes: [
        {
          id: "search",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_SEARCH_NOTION_PAGE", arguments: { query: "{{input.query}}", filter_value: "page" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["search"],
          if: "search.ok",
          args: { action: "write", name: "notion-search.md", content: "# {{input.query}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Notion search saved." },
    },
  },
  {
    key: "notion-to-discord",
    weight: 100,
    definition: {
      name: "Notion page → Discord",
      description: "Search Notion and post results to Discord.",
      triggers: ["notion to discord", "share notion", "notion update discord"],
      inputs: { query: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        {
          id: "search",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_SEARCH_NOTION_PAGE", arguments: { query: "{{input.query}}", filter_value: "page" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["search"],
          if: "search.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📝 Notion: {{input.query}}\n{{search.output}}" },
        },
      ],
      output: { template: "Posted Notion results to Discord." },
    },
  },
  {
    key: "drive-search-save",
    weight: 100,
    definition: {
      name: "Drive search → artifact",
      description: "Search Google Drive files and save results as an artifact.",
      triggers: ["search drive", "find files", "drive lookup"],
      inputs: { query: { type: "string", required: true } },
      nodes: [
        {
          id: "search",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLEDRIVE_FIND_FILE", arguments: { query: "{{input.query}}", pageSize: 20 } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["search"],
          if: "search.ok",
          args: { action: "write", name: "drive-search.md", content: "# {{input.query}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Drive search saved." },
    },
  },
  {
    key: "drive-file-to-discord",
    weight: 100,
    definition: {
      name: "Drive file → Discord",
      description: "Find a Drive file and post its details to Discord.",
      triggers: ["find file discord", "drive file discord", "share drive file"],
      inputs: { query: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        {
          id: "find",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLEDRIVE_FIND_FILE", arguments: { query: "{{input.query}}", pageSize: 5 } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["find"],
          if: "find.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📁 Drive: {{input.query}}\n{{find.output}}" },
        },
      ],
      output: { template: "Posted Drive results to Discord." },
    },
  },
  {
    key: "github-issue-create",
    weight: 100,
    definition: {
      name: "Create GitHub issue",
      description: "File a new issue on a GitHub repository.",
      triggers: ["create issue", "file a bug", "open github issue"],
      inputs: { owner: { type: "string", required: true }, repo: { type: "string", required: true }, title: { type: "string", required: true }, body: { type: "string", required: true } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "GITHUB_CREATE_AN_ISSUE", arguments: { owner: "{{input.owner}}", repo: "{{input.repo}}", title: "{{input.title}}", body: "{{input.body}}" } },
        },
      ],
      output: { template: "Issue created." },
    },
  },
  {
    key: "research-trending-topics",
    weight: 100,
    definition: {
      name: "Trending topics digest",
      description: "Research several trending topics in parallel and compile a digest.",
      triggers: ["trending topics", "what is trending", "hot topics"],
      inputs: { topics: { type: "json", required: true } },
      nodes: [
        {
          id: "research_each",
          tool: "sandbox_web_search",
          foreach: "{{input.topics}}",
          args: { query: "trending now: {{item}}" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["research_each"],
          args: { action: "write", name: "trending-topics.md", content: "# Trending topics\n\n{{research_each.output}}" },
        },
      ],
      output: { template: "Trending topics digest saved." },
    },
  },
  {
    key: "research-competitor-scan",
    weight: 100,
    definition: {
      name: "Competitor scan → artifact",
      description: "Research a list of competitors and save a comparison artifact.",
      triggers: ["competitor research", "competitor scan", "compare competitors"],
      inputs: { competitors: { type: "json", required: true }, focus: { type: "string", default: "product and pricing" } },
      nodes: [
        {
          id: "scan_each",
          tool: "sandbox_web_search",
          foreach: "{{input.competitors}}",
          args: { query: "{{item}} {{input.focus}}" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["scan_each"],
          args: { action: "write", name: "competitor-scan.md", content: "# Competitor scan ({{input.focus}})\n\n{{scan_each.output}}" },
        },
      ],
      output: { template: "Competitor scan saved." },
    },
  },
  {
    key: "research-deep-brief",
    weight: 100,
    definition: {
      name: "Deep research brief → artifact",
      description: "Run deep research on a question and save the cited report.",
      triggers: ["deep research", "research report", "comprehensive research"],
      inputs: { question: { type: "string", required: true } },
      nodes: [
        { id: "research", tool: "sandbox_research", label: "Deep research", args: { objective: "{{input.question}}" }, retry: { attempts: 2, backoff_ms: 5000 } },
        {
          id: "save",
          tool: "artifact",
          needs: ["research"],
          if: "research.ok",
          args: { action: "write", name: "research-brief.md", content: "# {{input.question}}\n\n{{research.output}}" },
        },
      ],
      output: { template: "Research brief saved." },
    },
  },
  {
    key: "web-alert-discord",
    weight: 100,
    definition: {
      name: "Web alert → Discord",
      description: "Search the web for a topic and post results to Discord.",
      triggers: ["web alert", "search and post", "google and discord"],
      inputs: { query: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        { id: "search", tool: "sandbox_web_search", args: { query: "{{input.query}}" } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["search"],
          if: "search.ok",
          args: { channel_id: "{{input.channel_id}}", content: "🔎 {{input.query}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Posted web results to Discord." },
    },
  },
  {
    key: "web-alert-slack",
    weight: 100,
    definition: {
      name: "Web alert → Slack",
      description: "Search the web and post results to a Slack channel.",
      triggers: ["web to slack", "search slack", "google slack"],
      inputs: { query: { type: "string", required: true }, slack_channel: { type: "string", required: true } },
      nodes: [
        { id: "search", tool: "sandbox_web_search", args: { query: "{{input.query}}" } },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["search"],
          if: "search.ok",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "🔎 {{input.query}}\n\n{{search.output}}" } },
        },
      ],
      output: { template: "Posted web results to Slack." },
    },
  },
  {
    key: "url-snapshot-artifact",
    weight: 100,
    definition: {
      name: "URL snapshot → artifact",
      description: "Fetch a URL and save the response as an artifact.",
      triggers: ["fetch url", "snapshot page", "save webpage"],
      inputs: { url: { type: "string", required: true }, name: { type: "string", default: "snapshot.md" } },
      nodes: [
        { id: "fetch", tool: "http_request", args: { url: "{{input.url}}", method: "GET" }, retry: { attempts: 2, backoff_ms: 1000 } },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "{{input.name}}", content: "# {{input.url}}\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Snapshot saved." },
    },
  },
  {
    key: "status-page-monitor",
    weight: 100,
    definition: {
      name: "Status page monitor → Discord",
      description: "Fetch a status URL and post the result to Discord.",
      triggers: ["status check", "monitor status", "is it down"],
      inputs: { url: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        { id: "ping", tool: "http_request", args: { url: "{{input.url}}", method: "GET" }, retry: { attempts: 2, backoff_ms: 2000 } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["ping"],
          args: { channel_id: "{{input.channel_id}}", content: "🩺 Status {{input.url}}:\n{{ping.output}}" },
        },
      ],
      output: { template: "Status posted." },
    },
  },
  {
    key: "exec-data-pipeline",
    weight: 100,
    definition: {
      name: "Shell pipeline → artifact",
      description: "Run a shell command and save its output as an artifact.",
      triggers: ["run script", "shell command", "exec pipeline"],
      inputs: { command: { type: "string", required: true }, name: { type: "string", default: "output.txt" } },
      nodes: [
        { id: "run", tool: "sandbox_exec", label: "Run command", args: { command: "{{input.command}}" }, retry: { attempts: 1 } },
        {
          id: "save",
          tool: "artifact",
          needs: ["run"],
          if: "run.ok",
          args: { action: "write", name: "{{input.name}}", content: "```\n{{run.output}}\n```" },
        },
      ],
      output: { template: "Command output saved." },
    },
  },
  {
    key: "exec-report-generate",
    weight: 100,
    definition: {
      name: "Generate report via script",
      description: "Run a script that produces a report, then save it.",
      triggers: ["generate report", "script report", "build report"],
      inputs: { command: { type: "string", required: true }, name: { type: "string", default: "report.md" } },
      nodes: [
        { id: "run", tool: "sandbox_exec", label: "Generate", args: { command: "{{input.command}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["run"],
          if: "run.ok",
          args: { action: "write", name: "{{input.name}}", content: "{{run.output}}" },
        },
      ],
      output: { template: "Report generated." },
    },
  },
  {
    key: "multi-source-brief",
    weight: 100,
    definition: {
      name: "Email + calendar + Slack brief",
      description: "Fetch Gmail, calendar and Slack in parallel, then compile one brief.",
      triggers: ["full brief", "everything brief", "all sources"],
      inputs: { day_start: { type: "string", required: true }, day_end: { type: "string", required: true }, slack_channel: { type: "string", required: true } },
      nodes: [
        {
          id: "email",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { label_ids: ["INBOX", "UNREAD"], max_results: 10, include_payload: false } },
        },
        {
          id: "cal",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.day_start}}", timeMax: "{{input.day_end}}", maxResults: 20, singleEvents: true } },
        },
        {
          id: "slack",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.slack_channel}}", limit: 15 } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["email", "cal", "slack"],
          args: {
            action: "write",
            name: "daily-brief.md",
            content: "# Daily brief\n\n## Email\n{{email.output}}\n\n## Calendar\n{{cal.output}}\n\n## Slack\n{{slack.output}}",
          },
        },
      ],
      output: { template: "Compiled the full brief." },
    },
  },
  {
    key: "github-repo-digest",
    weight: 100,
    definition: {
      name: "Repo digest → Discord",
      description: "List issues and post a repo digest to Discord.",
      triggers: ["repo digest", "github digest", "repo update"],
      inputs: { owner: { type: "string", required: true }, repo: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        {
          id: "issues",
          tool: "composio_execute",
          args: { tool_slug: "GITHUB_LIST_REPOSITORY_ISSUES", arguments: { owner: "{{input.owner}}", repo: "{{input.repo}}", state: "open", per_page: 10 } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["issues"],
          if: "issues.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📦 {{input.owner}}/{{input.repo}} digest:\n{{issues.output}}" },
        },
      ],
      output: { template: "Posted repo digest." },
    },
  },
  {
    key: "email-attachment-search",
    weight: 100,
    definition: {
      name: "Email attachment hunt",
      description: "Search Gmail for emails with attachments matching a query.",
      triggers: ["email attachment", "find attachment", "has attachment"],
      inputs: { query: { type: "string", required: true }, max_results: { type: "number", default: 10 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "GMAIL_FETCH_EMAILS", arguments: { query: "{{input.query}} has:attachment", max_results: "{{input.max_results}}", include_payload: false } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "attachments.md", content: "# Attachments: {{input.query}}\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Attachment search saved." },
    },
  },
  {
    key: "calendar-freebusy-check",
    weight: 100,
    definition: {
      name: "Calendar free/busy check",
      description: "List events in a window to check availability.",
      triggers: ["am i free", "check calendar", "availability"],
      inputs: { window_start: { type: "string", required: true }, window_end: { type: "string", required: true } },
      nodes: [
        {
          id: "events",
          tool: "composio_execute",
          args: { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: "{{input.window_start}}", timeMax: "{{input.window_end}}", maxResults: 30, singleEvents: true, orderBy: "startTime" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["events"],
          if: "events.ok",
          args: { action: "write", name: "availability.md", content: "# Availability {{input.window_start}} → {{input.window_end}}\n\n{{events.output}}" },
        },
      ],
      output: { template: "Availability check saved." },
    },
  },
  {
    key: "discord-announcement-broadcast",
    weight: 100,
    definition: {
      name: "Broadcast announcement",
      description: "Post the same announcement to multiple Discord channels.",
      triggers: ["broadcast", "announce everywhere", "post to all channels"],
      inputs: { channel_ids: { type: "json", required: true }, message: { type: "string", required: true } },
      nodes: [
        {
          id: "post_each",
          tool: "discord_send_message",
          foreach: "{{input.channel_ids}}",
          args: { channel_id: "{{item}}", content: "📢 {{input.message}}" },
        },
      ],
      output: { template: "Broadcast complete." },
    },
  },
  {
    key: "research-compare-three",
    weight: 100,
    definition: {
      name: "Compare three topics",
      description: "Research three topics in parallel and save a comparison.",
      triggers: ["compare three", "three way comparison", "versus three"],
      inputs: { topics: { type: "json", required: true } },
      nodes: [
        {
          id: "research_each",
          tool: "sandbox_web_search",
          foreach: "{{input.topics}}",
          args: { query: "compare: {{item}}" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["research_each"],
          args: { action: "write", name: "three-way-compare.md", content: "# Comparison\n\n{{research_each.output}}" },
        },
      ],
      output: { template: "Three-way comparison saved." },
    },
  },
  {
    key: "notion-doc-from-research",
    weight: 100,
    definition: {
      name: "Research → Notion doc",
      description: "Research a topic and save the findings as a Notion page.",
      triggers: ["research to notion", "save research", "notion research"],
      inputs: { topic: { type: "string", required: true }, title: { type: "string", required: true } },
      nodes: [
        { id: "research", tool: "sandbox_web_search", args: { query: "{{input.topic}}" } },
        {
          id: "save",
          tool: "composio_execute",
          needs: ["research"],
          if: "research.ok",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", markdown: "# {{input.topic}}\n\n{{research.output}}" } },
        },
      ],
      output: { template: "Saved research to Notion." },
    },
  },
  {
    key: "webhook-health-check",
    weight: 100,
    definition: {
      name: "Webhook endpoint check",
      description: "POST to a webhook URL and save the response.",
      triggers: ["webhook test", "test webhook", "ping webhook"],
      inputs: { url: { type: "string", required: true }, body: { type: "string", default: "{}" } },
      nodes: [
        {
          id: "post",
          tool: "http_request",
          args: { url: "{{input.url}}", method: "POST", headers: { "content-type": "application/json" }, body: "{{input.body}}" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["post"],
          if: "post.ok",
          args: { action: "write", name: "webhook-result.md", content: "# Webhook {{input.url}}\n\n{{post.output}}" },
        },
      ],
      output: { template: "Webhook check complete." },
    },
  },
  {
    key: "daily-standup-compile",
    weight: 100,
    definition: {
      name: "Compile standup notes",
      description: "Read a channel's recent messages and compile standup notes.",
      triggers: ["standup notes", "compile standup", "daily standup"],
      inputs: { channel_id: { type: "string", required: true }, limit: { type: "number", default: 50 } },
      nodes: [
        { id: "read", tool: "discord_read_messages", args: { channel_id: "{{input.channel_id}}", limit: "{{input.limit}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["read"],
          if: "read.ok",
          args: { action: "write", name: "standup-notes.md", content: "# Standup notes\n\n{{read.output}}" },
        },
      ],
      output: { template: "Standup notes saved." },
    },
  },
  {
    key: "incident-timeline-build",
    weight: 100,
    definition: {
      name: "Incident timeline → artifact",
      description: "Read an incident channel and build a timeline artifact.",
      triggers: ["incident timeline", "incident report", "postmortem draft"],
      inputs: { channel_id: { type: "string", required: true }, limit: { type: "number", default: 100 } },
      nodes: [
        { id: "read", tool: "discord_read_messages", args: { channel_id: "{{input.channel_id}}", limit: "{{input.limit}}" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["read"],
          if: "read.ok",
          args: { action: "write", name: "incident-timeline.md", content: "# Incident timeline\n\n{{read.output}}" },
        },
      ],
      output: { template: "Incident timeline saved." },
    },
  },
  {
    key: "faq-builder",
    weight: 100,
    definition: {
      name: "Build FAQ from questions",
      description: "Research a list of questions and compile an FAQ artifact.",
      triggers: ["build faq", "faq document", "answer these questions"],
      inputs: { questions: { type: "json", required: true } },
      nodes: [
        {
          id: "research_each",
          tool: "sandbox_web_search",
          foreach: "{{input.questions}}",
          args: { query: "{{item}}" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["research_each"],
          args: { action: "write", name: "faq.md", content: "# FAQ\n\n{{research_each.output}}" },
        },
      ],
      output: { template: "FAQ saved." },
    },
  },
  {
    key: "glossary-builder",
    weight: 100,
    definition: {
      name: "Build glossary",
      description: "Research a list of terms and compile a glossary artifact.",
      triggers: ["build glossary", "define terms", "glossary"],
      inputs: { terms: { type: "json", required: true } },
      nodes: [
        {
          id: "research_each",
          tool: "sandbox_web_search",
          foreach: "{{input.terms}}",
          args: { query: "{{item}} definition" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["research_each"],
          args: { action: "write", name: "glossary.md", content: "# Glossary\n\n{{research_each.output}}" },
        },
      ],
      output: { template: "Glossary saved." },
    },
  },
  {
    key: "release-notes-draft",
    weight: 100,
    definition: {
      name: "Draft release notes",
      description: "Research recent changes for a product and draft release notes.",
      triggers: ["release notes", "what's new", "changelog draft"],
      inputs: { product: { type: "string", required: true }, version: { type: "string", required: false } },
      nodes: [
        { id: "research", tool: "sandbox_web_search", args: { query: "{{input.product}} {{input.version}} release notes changes" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["research"],
          if: "research.ok",
          args: { action: "write", name: "release-notes.md", content: "# Release notes: {{input.product}}\n\n{{research.output}}" },
        },
      ],
      output: { template: "Release notes drafted." },
    },
  },
  {
    key: "docs-lookup-brief",
    weight: 100,
    definition: {
      name: "Docs lookup → artifact",
      description: "Search documentation for a topic and save a brief.",
      triggers: ["docs lookup", "find documentation", "how to"],
      inputs: { topic: { type: "string", required: true } },
      nodes: [
        { id: "search", tool: "sandbox_web_search", args: { query: "{{input.topic}} documentation" } },
        {
          id: "save",
          tool: "artifact",
          needs: ["search"],
          if: "search.ok",
          args: { action: "write", name: "docs-brief.md", content: "# {{input.topic}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Docs brief saved." },
    },
  },
  {
    key: "price-watch-alert",
    weight: 100,
    definition: {
      name: "Price watch → Discord",
      description: "Search for a product's price and post an alert to Discord.",
      triggers: ["price check", "price alert", "how much does"],
      inputs: { product: { type: "string", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        { id: "search", tool: "sandbox_web_search", args: { query: "{{input.product}} price" } },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["search"],
          if: "search.ok",
          args: { channel_id: "{{input.channel_id}}", content: "💲 {{input.product}} price:\n{{search.output}}" },
        },
      ],
      output: { template: "Posted price check." },
    },
  },
  {
    key: "news-roundup-discord",
    weight: 100,
    definition: {
      name: "News roundup → Discord",
      description: "Research several news topics and post a roundup to Discord.",
      triggers: ["news roundup", "daily news", "news digest"],
      inputs: { topics: { type: "json", required: true }, channel_id: { type: "string", required: true } },
      nodes: [
        {
          id: "search_each",
          tool: "sandbox_web_search",
          foreach: "{{input.topics}}",
          args: { query: "latest news: {{item}}" },
          retry: { attempts: 2, backoff_ms: 1000 },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["search_each"],
          args: { channel_id: "{{input.channel_id}}", content: "📰 News roundup:\n{{search_each.output}}" },
        },
      ],
      output: { template: "Posted news roundup." },
    },
  },
]
// Extra batches live in scripts/blueprints-extra/ so they can be authored independently.
BLUEPRINTS.push(...batch6, ...batch7, ...batch8, ...batch9, ...batch10)
// Backfill triggers on older blueprints that predate the deterministic router — without them
// they can never win a confident match. Existing triggers always win.
for (const bp of BLUEPRINTS) {
  if (!bp.definition.triggers?.length && TRIGGER_BACKFILL[bp.key]) {
    bp.definition.triggers = TRIGGER_BACKFILL[bp.key]
  }
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
let inserted = 0
let skipped = 0
for (const userId of userIds) {
  for (const bp of BLUEPRINTS) {
    const existing = await pool.query(
      `SELECT definition FROM dag_blueprints WHERE user_id=$1 AND key=$2 AND version=1`,
      [userId, bp.key],
    )
    if (existing.rowCount) {
      const stored = existing.rows[0].definition
      // jsonb does not preserve key order, so compare structurally, not by stringify.
      const same = isDeepStrictEqual(stored, bp.definition)
      if (same) {
        skipped++
        continue
      }
      await pool.query(
        `UPDATE dag_blueprints SET definition=$3, weight=$4, status='active' WHERE user_id=$1 AND key=$2 AND version=1`,
        [userId, bp.key, JSON.stringify(bp.definition), bp.weight],
      )
      console.log(`updated ${bp.key} -> ${userId}`)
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
