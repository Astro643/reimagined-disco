// batch8: Slack + Notion workflows
export default [
  // ---- Slack reads → Discord / artifacts ----
  {
    key: "slack-standup-to-discord",
    weight: 100,
    definition: {
      name: "Slack standup → Discord",
      description: "Fetch a Slack standup channel and post the digest to Discord.",
      triggers: ["slack standup to discord", "post standup to discord", "standup digest discord"],
      inputs: { slack_channel: { type: "string", required: true }, channel_id: { type: "string", required: true }, limit: { type: "number", default: 20 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.slack_channel}}", limit: "{{input.limit}}" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📋 Standup digest\n{{fetch.output}}" },
        },
      ],
      output: { template: "Posted Slack standup digest to Discord." },
    },
  },
  {
    key: "slack-digest-to-discord-daily",
    weight: 100,
    definition: {
      name: "Daily Slack digest → Discord",
      description: "Read today's Slack messages and forward a digest to a Discord channel.",
      triggers: ["daily slack digest", "slack to discord daily", "forward slack digest"],
      inputs: { slack_channel: { type: "string", required: true }, channel_id: { type: "string", required: true }, limit: { type: "number", default: 30 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.slack_channel}}", limit: "{{input.limit}}" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { channel_id: "{{input.channel_id}}", content: "💬 Slack digest\n{{fetch.output}}" },
        },
      ],
      output: { template: "Slack digest forwarded to Discord." },
    },
  },
  {
    key: "slack-thread-export-artifact",
    weight: 100,
    definition: {
      name: "Slack thread export",
      description: "Fetch a Slack thread parent message and save the thread as an artifact.",
      triggers: ["export slack thread", "save slack thread", "slack thread archive"],
      inputs: { channel: { type: "string", required: true }, thread_ts: { type: "string", required: true }, limit: { type: "number", default: 50 } },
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
          args: { action: "write", name: "slack-thread-{{input.thread_ts}}.md", content: "# Slack thread\n\nParent: {{input.thread_ts}}\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Thread exported." },
    },
  },
  {
    key: "slack-channel-inventory-artifact",
    weight: 100,
    definition: {
      name: "Slack channel inventory",
      description: "List Slack channels and save the inventory as an artifact.",
      triggers: ["list slack channels", "slack channel list", "slack channels inventory"],
      inputs: { limit: { type: "number", default: 100 } },
      nodes: [
        {
          id: "list",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_LIST_ALL_CHANNELS", arguments: { limit: "{{input.limit}}" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["list"],
          if: "list.ok",
          args: { action: "write", name: "slack-channels.md", content: "# Slack channels\n\n{{list.output}}" },
        },
      ],
      output: { template: "Channel inventory saved." },
    },
  },
  {
    key: "slack-search-messages-artifact",
    weight: 100,
    definition: {
      name: "Slack message search",
      description: "Search Slack messages for a query and save matches as an artifact.",
      triggers: ["search slack messages", "find in slack", "slack search"],
      inputs: { query: { type: "string", required: true }, channel: { type: "string", default: "" } },
      nodes: [
        {
          id: "search",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_SEARCH_MESSAGES", arguments: { query: "{{input.query}}", channel: "{{input.channel}}", count: 20 } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["search"],
          if: "search.ok",
          args: { action: "write", name: "slack-search-{{input.query}}.md", content: "# Slack search: {{input.query}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Slack search results saved." },
    },
  },
  {
    key: "slack-urgent-alerts",
    weight: 100,
    definition: {
      name: "Slack urgent keyword alert",
      description: "Scan a Slack channel for urgent keywords and flag matches.",
      triggers: ["slack urgent alerts", "watch slack for urgent", "slack keyword alert"],
      inputs: { channel: { type: "string", required: true }, limit: { type: "number", default: 30 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.channel}}", limit: "{{input.limit}}" } },
        },
        {
          id: "alert",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok && fetch.output contains urgent",
          args: { action: "write", name: "slack-urgent.md", content: "# Urgent Slack messages\n\n{{fetch.output}}" },
        },
        {
          id: "quiet",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok && fetch.output not contains urgent",
          args: { action: "write", name: "slack-quiet.md", content: "# No urgent messages in {{input.channel}}\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Urgent scan complete." },
    },
  },
  {
    key: "slack-file-drop-note",
    weight: 100,
    definition: {
      name: "Slack file drop",
      description: "Upload a text file into a Slack channel as a note.",
      triggers: ["upload file to slack", "share file in slack", "slack file upload"],
      inputs: { channel: { type: "string", required: true }, filename: { type: "string", required: true }, content: { type: "string", required: true } },
      nodes: [
        {
          id: "upload",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_UPLOAD_OR_CREATE_A_FILE_IN_SLACK", arguments: { channels: "{{input.channel}}", filename: "{{input.filename}}", title: "{{input.filename}}", content: "{{input.content}}" } },
        },
      ],
      output: { template: "Uploaded {{input.filename}} to Slack." },
    },
  },
  {
    key: "slack-user-directory-artifact",
    weight: 100,
    definition: {
      name: "Slack user directory",
      description: "List Slack workspace users and save the directory as an artifact.",
      triggers: ["slack user list", "list slack users", "slack directory"],
      inputs: { limit: { type: "number", default: 100 } },
      nodes: [
        {
          id: "list",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_LIST_ALL_USERS", arguments: { limit: "{{input.limit}}" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["list"],
          if: "list.ok",
          args: { action: "write", name: "slack-users.md", content: "# Slack users\n\n{{list.output}}" },
        },
      ],
      output: { template: "User directory saved." },
    },
  },
  {
    key: "slack-reaction-add",
    weight: 100,
    definition: {
      name: "Slack add reaction",
      description: "Add an emoji reaction to a Slack message by timestamp.",
      triggers: ["react to slack message", "add slack reaction", "slack emoji react"],
      inputs: { channel: { type: "string", required: true }, timestamp: { type: "string", required: true }, name: { type: "string", required: true } },
      nodes: [
        {
          id: "react",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_ADD_REACTION_TO_AN_ITEM", arguments: { channel: "{{input.channel}}", timestamp: "{{input.timestamp}}", name: "{{input.name}}" } },
        },
      ],
      output: { template: "Reaction added." },
    },
  },
  {
    key: "slack-channel-topic-update",
    weight: 100,
    definition: {
      name: "Slack channel topic update",
      description: "Update a Slack channel's topic.",
      triggers: ["update slack topic", "set slack channel topic", "slack topic change"],
      inputs: { channel: { type: "string", required: true }, topic: { type: "string", required: true } },
      nodes: [
        {
          id: "set",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_SET_THE_TOPIC_OF_A_CONVERSATION", arguments: { channel: "{{input.channel}}", topic: "{{input.topic}}" } },
        },
      ],
      output: { template: "Topic updated." },
    },
  },
  {
    key: "slack-poll-post",
    weight: 100,
    definition: {
      name: "Slack poll post",
      description: "Post a poll-style question with numbered options to Slack.",
      triggers: ["slack poll", "post poll to slack", "slack vote question"],
      inputs: { channel: { type: "string", required: true }, question: { type: "string", required: true }, options: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "📊 {{input.question}}\n\n{{input.options}}" } },
        },
      ],
      output: { template: "Poll posted to Slack." },
    },
  },
  {
    key: "slack-status-update-post",
    weight: 100,
    definition: {
      name: "Slack status update",
      description: "Post a formatted status update to a Slack channel.",
      triggers: ["slack status update", "post status to slack", "slack progress update"],
      inputs: { channel: { type: "string", required: true }, status: { type: "string", required: true }, detail: { type: "string", default: "" } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "🟡 Status: {{input.status}}\n{{input.detail}}" } },
        },
      ],
      output: { template: "Status posted." },
    },
  },
  {
    key: "slack-deploy-note-post",
    weight: 100,
    definition: {
      name: "Slack deploy note",
      description: "Post a deployment note with version and changelog to Slack.",
      triggers: ["slack deploy note", "post deploy to slack", "slack release deploy"],
      inputs: { channel: { type: "string", required: true }, version: { type: "string", required: true }, notes: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "🚀 Deployed v{{input.version}}\n\n{{input.notes}}" } },
        },
      ],
      output: { template: "Deploy note posted." },
    },
  },
  {
    key: "slack-meeting-agenda-post",
    weight: 100,
    definition: {
      name: "Slack meeting agenda",
      description: "Post a meeting agenda to a Slack channel before the meeting.",
      triggers: ["slack meeting agenda", "post agenda to slack", "slack standup agenda"],
      inputs: { channel: { type: "string", required: true }, title: { type: "string", required: true }, agenda: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "📅 {{input.title}}\n\n{{input.agenda}}" } },
        },
      ],
      output: { template: "Agenda posted to Slack." },
    },
  },
  {
    key: "slack-release-notes-post",
    weight: 100,
    definition: {
      name: "Slack release notes",
      description: "Post formatted release notes to a Slack channel.",
      triggers: ["slack release notes", "post release notes slack", "slack changelog post"],
      inputs: { channel: { type: "string", required: true }, version: { type: "string", required: true }, notes: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "📝 Release v{{input.version}}\n\n{{input.notes}}" } },
        },
      ],
      output: { template: "Release notes posted." },
    },
  },
  {
    key: "slack-feedback-collect-post",
    weight: 100,
    definition: {
      name: "Slack feedback request",
      description: "Post a feedback request prompt to a Slack channel.",
      triggers: ["slack feedback request", "ask feedback on slack", "slack feedback prompt"],
      inputs: { channel: { type: "string", required: true }, topic: { type: "string", required: true } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "💬 We'd love your feedback on {{input.topic}} — drop thoughts in this thread!" } },
        },
      ],
      output: { template: "Feedback request posted." },
    },
  },
  {
    key: "slack-incident-channel-alert",
    weight: 100,
    definition: {
      name: "Slack incident channel alert",
      description: "Post an incident alert to an on-call Slack channel.",
      triggers: ["slack incident alert", "post incident to slack", "oncall slack alert"],
      inputs: { channel: { type: "string", required: true }, summary: { type: "string", required: true }, severity: { type: "string", default: "SEV2" } },
      nodes: [
        {
          id: "post",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "🚨 Incident [{{input.severity}}]\n\n{{input.summary}}" } },
        },
      ],
      output: { template: "Incident alert posted." },
    },
  },
  // ---- Slack reads → Notion ----
  {
    key: "slack-message-to-notion",
    weight: 100,
    definition: {
      name: "Slack message → Notion",
      description: "Fetch a single Slack message and save it as a Notion page.",
      triggers: ["slack message to notion", "save slack message notion", "notion slack message"],
      inputs: { channel: { type: "string", required: true }, ts: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_MESSAGE_THREAD_FROM_A_CONVERSATION", arguments: { channel: "{{input.channel}}", ts: "{{input.ts}}" } },
        },
        {
          id: "save",
          tool: "composio_execute",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Slack message saved to Notion." },
    },
  },
  {
    key: "slack-weekly-recap-notion",
    weight: 100,
    definition: {
      name: "Weekly Slack recap → Notion",
      description: "Fetch a week's worth of Slack messages and save a recap page in Notion.",
      triggers: ["weekly slack recap", "slack week to notion", "slack weekly notes"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 100 } },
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
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Weekly recap saved to Notion." },
    },
  },
  {
    key: "slack-oncall-handoff-notion",
    weight: 100,
    definition: {
      name: "On-call handoff → Notion",
      description: "Compile the on-call Slack channel into a handoff page in Notion.",
      triggers: ["oncall handoff notion", "slack handoff to notion", "oncall notes notion"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 50 } },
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
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "On-call handoff: {{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# On-call handoff: {{input.title}}\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Handoff saved to Notion." },
    },
  },
  {
    key: "slack-important-saved-notion",
    weight: 100,
    definition: {
      name: "Important Slack → Notion",
      description: "Flag important Slack messages and archive them as a Notion page.",
      triggers: ["important slack to notion", "save important slack", "slack highlights notion"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 50 } },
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
          if: "fetch.ok && fetch.output contains important",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Important messages saved to Notion." },
    },
  },
  {
    key: "slack-incident-postmortem-notion",
    weight: 100,
    definition: {
      name: "Incident channel → postmortem",
      description: "Turn an incident Slack channel's messages into a Notion postmortem page.",
      triggers: ["incident postmortem notion", "slack incident to notion", "postmortem from slack"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 100 } },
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
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "Postmortem: {{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# Postmortem: {{input.title}}\n\n## Timeline\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Postmortem draft saved to Notion." },
    },
  },
  {
    key: "slack-todo-list-notion",
    weight: 100,
    definition: {
      name: "Slack todos → Notion",
      description: "Collect action items from a Slack channel into a Notion checklist page.",
      triggers: ["slack todos to notion", "action items notion", "slack tasks notion"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 50 } },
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
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n## Action items\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Todos saved to Notion." },
    },
  },
  {
    key: "slack-channel-archive-notion",
    weight: 100,
    definition: {
      name: "Slack archive → Notion",
      description: "Archive a Slack channel's recent history as a Notion page.",
      triggers: ["archive slack to notion", "slack channel archive", "notion slack archive"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 100 } },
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
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "Archive: {{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Channel archived to Notion." },
    },
  },
  // ---- Notion writes ----
  {
    key: "notion-daily-journal-page",
    weight: 100,
    definition: {
      name: "Daily Notion journal",
      description: "Create a dated daily journal page in Notion.",
      triggers: ["daily notion journal", "create notion daily page", "notion journal page"],
      inputs: { title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, notes: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{input.notes}}" } },
        },
      ],
      output: { template: "Journal page created." },
    },
  },
  {
    key: "notion-task-add-to-database",
    weight: 100,
    definition: {
      name: "Add task to Notion database",
      description: "Create a new task entry page inside a Notion database.",
      triggers: ["add task to notion", "notion database task", "create notion task"],
      inputs: { title: { type: "string", required: true }, database_id: { type: "string", required: true }, details: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.database_id}}", markdown: "{{input.details}}" } },
        },
      ],
      output: { template: "Task added to Notion database." },
    },
  },
  {
    key: "notion-database-query-artifact",
    weight: 100,
    definition: {
      name: "Notion database query",
      description: "Query a Notion database and save results as an artifact.",
      triggers: ["query notion database", "notion database query", "search notion database"],
      inputs: { database_id: { type: "string", required: true }, limit: { type: "number", default: 25 } },
      nodes: [
        {
          id: "query",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_QUERY_DATABASE", arguments: { database_id: "{{input.database_id}}", page_size: "{{input.limit}}" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["query"],
          if: "query.ok",
          args: { action: "write", name: "notion-db.md", content: "# Notion database\n\n{{query.output}}" },
        },
      ],
      output: { template: "Database query saved." },
    },
  },
  {
    key: "notion-page-update-append",
    weight: 100,
    definition: {
      name: "Append to Notion page",
      description: "Append markdown content to an existing Notion page.",
      triggers: ["append to notion page", "update notion page", "add to notion page"],
      inputs: { page_id: { type: "string", required: true }, content: { type: "string", required: true } },
      nodes: [
        {
          id: "update",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_UPDATE_PAGE", arguments: { page_id: "{{input.page_id}}", markdown: "{{input.content}}" } },
        },
      ],
      output: { template: "Page updated." },
    },
  },
  {
    key: "notion-search-results-slack",
    weight: 100,
    definition: {
      name: "Notion search → Slack",
      description: "Search Notion and post matching pages to a Slack channel.",
      triggers: ["notion search to slack", "share notion on slack", "notion results slack"],
      inputs: { query: { type: "string", required: true }, channel: { type: "string", required: true } },
      nodes: [
        {
          id: "search",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_SEARCH_NOTION_PAGE", arguments: { query: "{{input.query}}", filter_value: "page" } },
        },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["search"],
          if: "search.ok",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "📝 Notion: {{input.query}}\n{{search.output}}" } },
        },
      ],
      output: { template: "Notion results posted to Slack." },
    },
  },
  {
    key: "notion-tasks-to-discord",
    weight: 100,
    definition: {
      name: "Notion tasks → Discord",
      description: "Query a Notion tasks database and post open items to Discord.",
      triggers: ["notion tasks to discord", "discord notion tasks", "post notion tasks discord"],
      inputs: { database_id: { type: "string", required: true }, channel_id: { type: "string", required: true }, limit: { type: "number", default: 20 } },
      nodes: [
        {
          id: "query",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_QUERY_DATABASE", arguments: { database_id: "{{input.database_id}}", page_size: "{{input.limit}}" } },
        },
        {
          id: "post",
          tool: "discord_send_message",
          needs: ["query"],
          if: "query.ok",
          args: { channel_id: "{{input.channel_id}}", content: "📋 Notion tasks\n{{query.output}}" },
        },
      ],
      output: { template: "Notion tasks posted to Discord." },
    },
  },
  {
    key: "notion-meeting-notes-page",
    weight: 100,
    definition: {
      name: "Meeting notes → Notion",
      description: "Create a Notion page with meeting notes and action items.",
      triggers: ["meeting notes to notion", "notion meeting notes", "save meeting notes"],
      inputs: { title: { type: "string", required: true }, notes: { type: "string", required: true }, parent_id: { type: "string", default: "" }, attendees: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n**Attendees:** {{input.attendees}}\n\n## Notes\n\n{{input.notes}}\n\n## Action items\n\n- [ ]" } },
        },
      ],
      output: { template: "Meeting notes saved to Notion." },
    },
  },
  {
    key: "notion-create-database",
    weight: 100,
    definition: {
      name: "Create Notion database",
      description: "Create a new Notion database under a parent page.",
      triggers: ["create notion database", "new notion database", "notion database create"],
      inputs: { title: { type: "string", required: true }, parent_id: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_DATABASE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}" } },
        },
      ],
      output: { template: "Notion database created." },
    },
  },
  {
    key: "notion-page-fetch-artifact",
    weight: 100,
    definition: {
      name: "Notion page → artifact",
      description: "Fetch a Notion page's content and save it as an artifact.",
      triggers: ["fetch notion page", "export notion page", "notion page to file"],
      inputs: { page_id: { type: "string", required: true } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_FETCH_BLOCK_CONTENTS", arguments: { block_id: "{{input.page_id}}" } },
        },
        {
          id: "save",
          tool: "artifact",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { action: "write", name: "notion-page-{{input.page_id}}.md", content: "# Notion page\n\n{{fetch.output}}" },
        },
      ],
      output: { template: "Page exported." },
    },
  },
  {
    key: "notion-decision-log-page",
    weight: 100,
    definition: {
      name: "Decision log entry",
      description: "Append a decision log entry to a Notion page.",
      triggers: ["notion decision log", "log decision notion", "notion decision entry"],
      inputs: { page_id: { type: "string", required: true }, decision: { type: "string", required: true }, rationale: { type: "string", default: "" } },
      nodes: [
        {
          id: "update",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_UPDATE_PAGE", arguments: { page_id: "{{input.page_id}}", markdown: "## {{input.decision}}\n\n{{input.rationale}}" } },
        },
      ],
      output: { template: "Decision logged." },
    },
  },
  {
    key: "notion-reading-list-page",
    weight: 100,
    definition: {
      name: "Notion reading list",
      description: "Create a Notion page listing articles to read.",
      triggers: ["notion reading list", "save reading list", "notion articles list"],
      inputs: { title: { type: "string", required: true }, items: { type: "string", required: true }, parent_id: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{input.items}}" } },
        },
      ],
      output: { template: "Reading list created." },
    },
  },
  {
    key: "notion-weekly-review-page",
    weight: 100,
    definition: {
      name: "Weekly review page",
      description: "Create a structured weekly review page in Notion.",
      triggers: ["weekly review notion", "create notion review", "notion weekly retro"],
      inputs: { title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, highlights: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n## Wins\n\n{{input.highlights}}\n\n## Blockers\n\n\n\n## Next week\n\n" } },
        },
      ],
      output: { template: "Review page created." },
    },
  },
  {
    key: "notion-feedback-page",
    weight: 100,
    definition: {
      name: "Feedback → Notion page",
      description: "Log user feedback as a new Notion page.",
      triggers: ["log feedback notion", "feedback to notion", "notion feedback entry"],
      inputs: { title: { type: "string", required: true }, feedback: { type: "string", required: true }, parent_id: { type: "string", default: "" }, source: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n**Source:** {{input.source}}\n\n{{input.feedback}}" } },
        },
      ],
      output: { template: "Feedback logged to Notion." },
    },
  },
  {
    key: "notion-research-to-page",
    weight: 100,
    definition: {
      name: "Research → Notion page",
      description: "Run deep research and save the report as a Notion page.",
      triggers: ["notion research writeup", "notion research page", "save research notion"],
      inputs: { objective: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" } },
      nodes: [
        { id: "research", tool: "sandbox_research", args: { objective: "{{input.objective}}" } },
        {
          id: "save",
          tool: "composio_execute",
          needs: ["research"],
          if: "research.ok",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{research.output}}" } },
        },
      ],
      output: { template: "Research saved to Notion." },
    },
  },
  {
    key: "notion-database-status-slack",
    weight: 100,
    definition: {
      name: "Notion DB status → Slack",
      description: "Query a Notion database, summarize, and post a status to Slack.",
      triggers: ["notion database to slack", "notion status slack", "db summary slack"],
      inputs: { database_id: { type: "string", required: true }, channel: { type: "string", required: true }, limit: { type: "number", default: 20 } },
      nodes: [
        {
          id: "query",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_QUERY_DATABASE", arguments: { database_id: "{{input.database_id}}", page_size: "{{input.limit}}" } },
        },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["query"],
          if: "query.ok",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "📊 Notion database update\n{{query.output}}" } },
        },
      ],
      output: { template: "Database status posted to Slack." },
    },
  },
  {
    key: "notion-page-comment",
    weight: 100,
    definition: {
      name: "Notion page comment",
      description: "Add a comment to a Notion page.",
      triggers: ["comment on notion page", "notion page comment", "add notion comment"],
      inputs: { page_id: { type: "string", required: true }, comment: { type: "string", required: true } },
      nodes: [
        {
          id: "comment",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_COMMENT", arguments: { parent_page_id: "{{input.page_id}}", comment: { content: "{{input.comment}}" } } },
        },
      ],
      output: { template: "Comment added." },
    },
  },
  {
    key: "notion-link-collection-page",
    weight: 100,
    definition: {
      name: "Notion link collection",
      description: "Create a Notion page collecting a list of links.",
      triggers: ["notion link collection", "save links to notion", "notion bookmarks"],
      inputs: { title: { type: "string", required: true }, links: { type: "string", required: true }, parent_id: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{input.links}}" } },
        },
      ],
      output: { template: "Link collection created." },
    },
  },
  {
    key: "notion-sprint-notes-page",
    weight: 100,
    definition: {
      name: "Sprint notes → Notion",
      description: "Create a sprint planning or retro notes page in Notion.",
      triggers: ["sprint notes to notion", "notion sprint page", "sprint retro notion"],
      inputs: { title: { type: "string", required: true }, notes: { type: "string", required: true }, parent_id: { type: "string", default: "" }, goals: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n## Goals\n\n{{input.goals}}\n\n## Notes\n\n{{input.notes}}" } },
        },
      ],
      output: { template: "Sprint notes saved." },
    },
  },
  {
    key: "notion-resource-digest-artifact",
    weight: 100,
    definition: {
      name: "Notion resource digest",
      description: "Search Notion resources and compile a digest artifact.",
      triggers: ["notion resource digest", "compile notion docs", "notion digest"],
      inputs: { query: { type: "string", required: true }, limit: { type: "number", default: 15 } },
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
          args: { action: "write", name: "notion-digest-{{input.query}}.md", content: "# Notion digest: {{input.query}}\n\n{{search.output}}" },
        },
      ],
      output: { template: "Notion digest saved." },
    },
  },
  {
    key: "notion-personal-wiki-page",
    weight: 100,
    definition: {
      name: "Personal wiki page",
      description: "Create a structured wiki-style page in Notion.",
      triggers: ["create notion wiki", "notion wiki page", "wiki page notion"],
      inputs: { title: { type: "string", required: true }, body: { type: "string", required: true }, parent_id: { type: "string", default: "" } },
      nodes: [
        {
          id: "create",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{input.body}}" } },
        },
      ],
      output: { template: "Wiki page created." },
    },
  },
  // ---- Cross Slack ↔ Notion ----
  {
    key: "slack-standup-to-notion",
    weight: 100,
    definition: {
      name: "Standup → Notion page",
      description: "Compile a Slack standup channel into a daily standup Notion page.",
      triggers: ["standup to notion", "slack standup notion", "notion standup page"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 30 } },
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
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "Standup: {{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# Standup: {{input.title}}\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Standup saved to Notion." },
    },
  },
  {
    key: "slack-thread-to-notion-transcript",
    weight: 100,
    definition: {
      name: "Slack thread transcript",
      description: "Export a full Slack thread as a transcript page in Notion.",
      triggers: ["slack thread transcript", "thread to notion transcript", "notion thread transcript"],
      inputs: { channel: { type: "string", required: true }, thread_ts: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 50 } },
      nodes: [
        {
          id: "fetch",
          tool: "composio_execute",
          args: { tool_slug: "SLACK_FETCH_CONVERSATION_HISTORY", arguments: { channel: "{{input.channel}}", limit: "{{input.limit}}" } },
        },
        {
          id: "save",
          tool: "composio_execute",
          needs: ["fetch"],
          if: "fetch.ok",
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "Transcript: {{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# Transcript: {{input.title}}\n\nThread: {{input.thread_ts}}\n\n{{fetch.output}}" } },
        },
      ],
      output: { template: "Transcript saved to Notion." },
    },
  },
  {
    key: "notion-database-to-slack",
    weight: 100,
    definition: {
      name: "Notion DB → Slack summary",
      description: "Query a Notion database and post a summary to a Slack channel.",
      triggers: ["share notion database slack", "post notion db slack", "notion summary slack"],
      inputs: { database_id: { type: "string", required: true }, channel: { type: "string", required: true }, limit: { type: "number", default: 20 } },
      nodes: [
        {
          id: "query",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_QUERY_DATABASE", arguments: { database_id: "{{input.database_id}}", page_size: "{{input.limit}}" } },
        },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["query"],
          if: "query.ok",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "📋 Notion database update\n{{query.output}}" } },
        },
      ],
      output: { template: "Database summary posted to Slack." },
    },
  },
  {
    key: "slack-to-notion-digest-confirm",
    weight: 100,
    definition: {
      name: "Slack → Notion + Slack confirm",
      description: "Save a Slack digest to Notion, then post a confirmation back to Slack.",
      triggers: ["slack to notion confirm", "save slack confirm slack", "notion slack roundtrip"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 30 } },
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
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "{{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# {{input.title}}\n\n{{fetch.output}}" } },
        },
        {
          id: "confirm",
          tool: "composio_execute",
          needs: ["save"],
          if: "save.ok",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "✅ Saved to Notion: {{input.title}}" } },
        },
      ],
      output: { template: "Saved to Notion and confirmed in Slack." },
    },
  },
  {
    key: "notion-page-to-slack-dm",
    weight: 100,
    definition: {
      name: "Notion page → Slack share",
      description: "Find a Notion page and share it to a Slack channel.",
      triggers: ["share notion page slack", "notion page to slack", "slack share notion"],
      inputs: { query: { type: "string", required: true }, channel: { type: "string", required: true } },
      nodes: [
        {
          id: "search",
          tool: "composio_execute",
          args: { tool_slug: "NOTION_SEARCH_NOTION_PAGE", arguments: { query: "{{input.query}}", filter_value: "page" } },
        },
        {
          id: "post",
          tool: "composio_execute",
          needs: ["search"],
          if: "search.ok",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.channel}}", markdown_text: "🔗 Notion: {{input.query}}\n{{search.output}}" } },
        },
      ],
      output: { template: "Notion page shared to Slack." },
    },
  },
  {
    key: "slack-to-notion-weekly-archive",
    weight: 100,
    definition: {
      name: "Weekly Slack → Notion archive",
      description: "Archive a full week of Slack messages into a structured Notion page.",
      triggers: ["weekly slack archive", "slack week archive notion", "notion weekly archive"],
      inputs: { slack_channel: { type: "string", required: true }, title: { type: "string", required: true }, parent_id: { type: "string", default: "" }, limit: { type: "number", default: 150 } },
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
          args: { tool_slug: "NOTION_CREATE_NOTION_PAGE", arguments: { title: "Weekly archive: {{input.title}}", parent_id: "{{input.parent_id}}", markdown: "# Weekly archive: {{input.title}}\n\n{{fetch.output}}" } },
        },
        {
          id: "note",
          tool: "composio_execute",
          needs: ["save"],
          if: "save.ok",
          args: { tool_slug: "SLACK_CHAT_POST_MESSAGE", arguments: { channel: "{{input.slack_channel}}", markdown_text: "📦 Weekly archive saved to Notion: {{input.title}}" } },
        },
      ],
      output: { template: "Weekly archive saved and confirmed." },
    },
  },
]
