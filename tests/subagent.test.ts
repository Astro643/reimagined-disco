import * as assert from "remix/assert"
import { describe, it } from "remix/test"

import {
  SUBAGENT_DAILY_LIMIT,
  SUBAGENT_MAX_PER_RUN,
  SUBAGENT_MAX_TURNS,
  subagentDelegateBrief,
  subagentDailyKey,
  subagentLabel,
} from "../app/lib/subagent.ts"
import type { AgentToolCall } from "../app/lib/agent-tools.ts"

const call = (tool: string, label = tool): AgentToolCall => ({
  tool: tool as AgentToolCall["tool"],
  label,
  arguments: {},
})

describe("subagent gating constants", () => {
  it("defaults to small caps", () => {
    assert.ok(SUBAGENT_MAX_PER_RUN <= 5)
    assert.ok(SUBAGENT_MAX_TURNS <= 10)
    assert.ok(SUBAGENT_DAILY_LIMIT > 0)
  })
})

describe("subagentDelegateBrief", () => {
  it("uses the available-tool guide and does not imply Browser is required for research", () => {
    const brief = subagentDelegateBrief("find current product pricing", "Compare the latest prices")
    assert.ok(brief.includes("only tools listed as available in your system instructions"))
    assert.ok(brief.includes("Web search and research do not require Browser"))
    assert.equal(brief.includes("sandbox_browse"), false)
  })
})

describe("subagentLabel / subagentDailyKey", () => {
  it("summarizes the cluster's tools and count", () => {
    const label = subagentLabel([call("sandbox_web_search"), call("sandbox_web_search"), call("discord_read_messages")])
    assert.ok(label.includes("3 lookups"))
    assert.ok(label.includes("web search"))
  })

  it("builds a per-user per-day key", () => {
    const key = subagentDailyKey("user-1", new Date("2025-06-15T12:00:00Z"))
    assert.equal(key, "subagents:user-1:2025-06-15")
  })
})
