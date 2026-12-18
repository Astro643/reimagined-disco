import * as assert from "remix/assert"
import { describe, it } from "remix/test"

import {
  evalCondition,
  fillBlueprintInputs,
  renderTemplate,
  resolveArgs,
  resolveForeach,
  topoLevels,
  validateBlueprint,
  type DagBlueprint,
  type SlotScope,
} from "../app/lib/dag.ts"

const scope = (over: Partial<SlotScope> = {}): SlotScope => ({
  inputs: { topic: "AI news", channel: "general" },
  nodes: new Map([
    ["search", { ok: true, output: "{\"items\":[{\"title\":\"A\"},{\"title\":\"B\"}]}", json: { items: [{ title: "A" }, { title: "B" }] } }],
    ["fail", { ok: false, output: "boom" }],
  ]),
  ...over,
})

describe("validateBlueprint", () => {
  const good = {
    name: "brief",
    inputs: { topic: { type: "string", required: true } },
    nodes: [
      { id: "a", tool: "sandbox_web_search", args: { query: "{{input.topic}}" } },
      { id: "b", tool: "artifact", needs: ["a"], args: { action: "write", name: "out.md", content: "{{a.output}}" } },
    ],
    output: { template: "done {{b.ok}}" },
  }

  it("accepts a valid blueprint", () => {
    const r = validateBlueprint(good)
    assert.equal(r.ok, true)
  })

  it("rejects unknown tools, dup ids, missing deps, cycles", () => {
    assert.equal(validateBlueprint({ ...good, nodes: [{ id: "a", tool: "rm_rf" }] }).ok, false)
    assert.equal(
      validateBlueprint({ ...good, nodes: [good.nodes[0], { ...good.nodes[0] }] }).ok,
      false,
    )
    assert.equal(
      validateBlueprint({ ...good, nodes: [{ id: "a", tool: "artifact", needs: ["zzz"] }] }).ok,
      false,
    )
    assert.equal(
      validateBlueprint({
        ...good,
        nodes: [
          { id: "a", tool: "artifact", needs: ["b"] },
          { id: "b", tool: "artifact", needs: ["a"] },
        ],
      }).ok,
      false,
    )
  })

  it("rejects bad conditions and oversized graphs", () => {
    assert.equal(
      validateBlueprint({ ...good, nodes: [{ id: "a", tool: "artifact", if: "a ==" }] }).ok,
      false,
    )
    const many = Array.from({ length: 51 }, (_, i) => ({ id: `n${i}`, tool: "artifact" }))
    assert.equal(validateBlueprint({ ...good, nodes: many }).ok, false)
  })
})

describe("topoLevels", () => {
  it("groups independent nodes into parallel levels", () => {
    const levels = topoLevels([
      { id: "a", tool: "artifact" },
      { id: "b", tool: "artifact" },
      { id: "c", tool: "artifact", needs: ["a", "b"] },
      { id: "d", tool: "artifact", needs: ["c"] },
    ])
    assert.equal(levels.length, 3)
    assert.deepEqual(levels[0].map((n) => n.id).sort(), ["a", "b"])
    assert.deepEqual(levels[1].map((n) => n.id), ["c"])
    assert.deepEqual(levels[2].map((n) => n.id), ["d"])
  })
})

describe("slots", () => {
  it("resolves input, node output, ok flag and json paths", () => {
    const args = resolveArgs(
      {
        q: "news about {{input.topic}}",
        exact: "{{search.json.items.0.title}}",
        flag: "{{search.ok}}",
        whole: "{{search.output}}",
      },
      scope(),
    ) as Record<string, unknown>
    assert.equal(args.q, "news about AI news")
    assert.equal(args.exact, "A")
    assert.equal(args.flag, true)
    assert.equal(typeof args.whole, "string")
  })

  it("keeps structured values for exact-slot args", () => {
    const args = resolveArgs({ items: "{{search.json.items}}" }, scope()) as Record<string, unknown>
    assert.deepEqual(args.items, [{ title: "A" }, { title: "B" }])
  })

  it("renders output templates and resolves foreach sources", () => {
    assert.equal(renderTemplate("got {{search.json.items.1.title}} for {{input.channel}}", scope()), "got B for general")
    const items = resolveForeach("{{search.json.items}}", scope())
    assert.equal(items?.length, 2)
    assert.equal(resolveForeach("{{missing.path}}", scope()), null)
  })
})

describe("conditions", () => {
  it("evaluates truthy, eq, ne, contains, exists and and/or", () => {
    const s = scope()
    assert.equal(evalCondition("search.ok", s), true)
    assert.equal(evalCondition("fail.ok", s), false)
    assert.equal(evalCondition("fail.ok == false", s), true)
    assert.equal(evalCondition("search.json.items contains A", s), true)
    assert.equal(evalCondition("input.channel == general", s), true)
    assert.equal(evalCondition("input.missing exists", s), false)
    assert.equal(evalCondition("search.ok && fail.ok", s), false)
    assert.equal(evalCondition("search.ok || fail.ok", s), true)
    assert.equal(evalCondition("search.ok && (input.channel == general)", s), true)
  })
})

describe("fillBlueprintInputs", () => {
  const def = (over: Partial<DagBlueprint> = {}): DagBlueprint => ({
    name: "t",
    inputs: {
      topic: { type: "string", required: true },
      channel: { type: "string" },
      limit: { type: "number" },
    },
    nodes: [{ id: "a", tool: "artifact", args: {} }],
    ...over,
  })

  it("fills free text from the trigger-stripped remainder", () => {
    const r = fillBlueprintInputs(
      def({ triggers: ["search the web for"] }),
      'search the web for "solid state batteries" please',
    )
    assert.equal(r?.topic, "solid state batteries")
  })

  it("falls back to the remainder when nothing is quoted", () => {
    const r = fillBlueprintInputs(def({ triggers: ["search the web for"] }), "search the web for EV news")
    assert.equal(r?.topic, "EV news")
  })

  it("extracts channel, limit and optional inputs opportunistically", () => {
    const r = fillBlueprintInputs(
      def({
        triggers: ["post digest to"],
        inputs: {
          topic: { type: "string", required: true },
          channel: { type: "string", required: true },
          limit: { type: "number", required: true },
        },
      }),
      "post digest to #general top 5 stories about AI",
    )
    assert.equal(r?.channel, "#general")
    assert.equal(r?.limit, 5)
    assert.equal(r?.topic, "top stories about AI")
  })

  it("returns null when a required input cannot be filled", () => {
    const r = fillBlueprintInputs(
      def({
        triggers: ["email"],
        inputs: {
          topic: { type: "string", required: true },
          recipient: { type: "string", required: true },
        },
      }),
      "email the team about the offsite",
    )
    assert.equal(r, null)
  })

  it("uses defaults instead of failing on defaulted required inputs", () => {
    const r = fillBlueprintInputs(
      def({
        triggers: ["daily standup"],
        inputs: { topic: { type: "string", required: true, default: "standup" } },
      }),
      "daily standup",
    )
    assert.equal(r !== null, true)
  })
})
