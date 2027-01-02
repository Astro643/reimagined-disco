import * as assert from "remix/assert"
import { describe, it } from "remix/test"

import { extractLearnedCalls, sanitizeLearnedBlueprint } from "../app/lib/blueprint-learn.ts"

const toolMsg = (call: unknown) => ({ role: "assistant", content: JSON.stringify({ type: "tool", call }) })
const batchMsg = (calls: unknown[]) => ({ role: "assistant", content: JSON.stringify({ type: "tools", calls }) })
const resultMsg = (tool: string, ok = true) => ({
  role: "tool",
  content: `${tool} (${ok ? "ok" : "failed"}): some output`,
})
const call = (tool: string, args: Record<string, unknown> = {}) => ({
  tool,
  label: tool,
  arguments: args,
})

describe("extractLearnedCalls", () => {
  it("rebuilds a simple run's calls with ok flags", () => {
    const messages = [
      { role: "user", content: "search for cats" },
      toolMsg(call("sandbox_web_search", { query: "cats" })),
      resultMsg("sandbox_web_search"),
    ]
    const calls = extractLearnedCalls(messages)
    assert.equal(calls?.length, 1)
    assert.equal(calls?.[0].tool, "sandbox_web_search")
    assert.equal(calls?.[0].ok, true)
    assert.deepEqual(calls?.[0].arguments, { query: "cats" })
  })

  it("pairs batch results to calls by tool name", () => {
    const messages = [
      batchMsg([
        call("discord_list_channels", { guild_id: "g" }),
        call("discord_list_roles", { guild_id: "g" }),
      ]),
      resultMsg("discord_list_roles"), // out of order on purpose
      resultMsg("discord_list_channels"),
    ]
    const calls = extractLearnedCalls(messages)
    assert.equal(calls?.length, 2)
    assert.equal(calls?.[0].tool, "discord_list_channels")
    assert.equal(calls?.[0].ok, true)
    assert.equal(calls?.[1].tool, "discord_list_roles")
    assert.equal(calls?.[1].ok, true)
  })

  it("returns null when any call failed", () => {
    const messages = [
      toolMsg(call("sandbox_web_search", { query: "x" })),
      resultMsg("sandbox_web_search", false),
    ]
    assert.equal(extractLearnedCalls(messages), null)
  })

  it("returns null for non-learnable tools", () => {
    for (const tool of ["discord_send_message", "http_request", "composio_execute", "sandbox_exec", "artifact"]) {
      const messages = [toolMsg(call(tool, {})), resultMsg(tool)]
      assert.equal(extractLearnedCalls(messages), null, tool)
    }
  })

  it("returns null on delegate turns and update_todos-only runs", () => {
    const delegated = [
      toolMsg(call("delegate", { instruction: "research cats" })),
      resultMsg("agent_subagent"),
    ]
    assert.equal(extractLearnedCalls(delegated), null)

    const todos = [
      toolMsg(call("update_todos", { done: ["a"] })),
      resultMsg("update_todos"),
    ]
    assert.equal(extractLearnedCalls(todos), null)
  })

  it("ignores update_todos results when pairing real calls", () => {
    const messages = [
      toolMsg(call("update_todos", {})),
      resultMsg("update_todos"),
      toolMsg(call("sandbox_web_search", { query: "q" })),
      resultMsg("sandbox_web_search"),
    ]
    const calls = extractLearnedCalls(messages)
    assert.equal(calls?.length, 1)
    assert.equal(calls?.[0].ok, true)
  })

  it("returns null on unparseable assistant JSON (compaction)", () => {
    const messages = [
      { role: "assistant", content: '{"type":"tool","call":{"tool":"sandbox_web_search","arg' },
      resultMsg("sandbox_web_search"),
    ]
    assert.equal(extractLearnedCalls(messages), null)
  })
})

describe("sanitizeLearnedBlueprint", () => {
  const good = {
    key: "Daily Python News",
    name: "Daily Python News",
    description: "Searches for Python news",
    triggers: ["python news", "latest python"],
    inputs: { topic: { type: "string", required: true } },
    nodes: [
      { id: "n1", tool: "sandbox_web_search", args: { query: "{{input.topic}} news" }, needs: [], label: "search" },
    ],
    output: { node: "n1" },
  }

  it("accepts a well-formed blueprint and normalizes the key", () => {
    const out = sanitizeLearnedBlueprint(good)
    assert.ok(out)
    assert.equal(out.key, "daily-python-news")
    assert.equal(out.definition.nodes.length, 1)
  })

  it("returns null on skip and on write-capable tools", () => {
    assert.equal(sanitizeLearnedBlueprint({ skip: true, reason: "one-off" }), null)
    const bad = { ...good, nodes: [{ id: "n1", tool: "discord_send_message", args: {} }] }
    assert.equal(sanitizeLearnedBlueprint(bad), null)
    const bad2 = { ...good, nodes: [{ id: "n1", tool: "http_request", args: { url: "https://x.com" } }] }
    assert.equal(sanitizeLearnedBlueprint(bad2), null)
  })

  it("rejects dangling or forward slot references", () => {
    const dangling = {
      ...good,
      nodes: [{ id: "n1", tool: "sandbox_web_search", args: { query: "{{input.missing}}" } }],
    }
    assert.equal(sanitizeLearnedBlueprint(dangling), null)

    const forward = {
      ...good,
      inputs: {},
      nodes: [
        { id: "n1", tool: "sandbox_web_search", args: { query: "{{n2.output}}" } },
        { id: "n2", tool: "sandbox_web_search", args: { query: "q" } },
      ],
      output: { node: "n2" },
    }
    assert.equal(sanitizeLearnedBlueprint(forward), null)

    const backward = {
      ...good,
      inputs: {},
      nodes: [
        { id: "n1", tool: "sandbox_web_search", args: { query: "q" } },
        { id: "n2", tool: "sandbox_research", args: { objective: "deep dive on {{n1.output}}" } },
      ],
      output: { node: "n2" },
    }
    assert.ok(sanitizeLearnedBlueprint(backward))
  })

  it("rejects invalid keys and oversized node lists", () => {
    assert.equal(sanitizeLearnedBlueprint({ ...good, key: "!!!" }), null)
    const many = {
      ...good,
      inputs: {},
      nodes: Array.from({ length: 9 }, (_, i) => ({
        id: `n${i + 1}`,
        tool: "sandbox_web_search",
        args: { query: `q${i}` },
      })),
      output: { node: "n9" },
    }
    assert.equal(sanitizeLearnedBlueprint(many), null)
  })
})
