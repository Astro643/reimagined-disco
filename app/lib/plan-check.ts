// Checks a model-written plan against the real server before the person ever sees it.
//
// The instant lane resolves names itself, so its IDs are real by construction. A plan written by a model is
// different: it can contain an ID that looks right and exists nowhere. Rather than let a Discord API error appear
// halfway through a run, every channel and role reference is checked against the live server and a plan with an
// unknown one is turned back into a plain question. Member IDs are not checked (only the first 100 members are
// known), but the Discord API itself rejects an ID that is not in the server.
import type { GuildEntities } from "./fastlane.ts"
import type { AgentToolCall } from "./agent-tools.ts"

export interface UnknownReference {
  step: number
  tool: string
  kind: "channel" | "role"
  id: string
}

export function findUnknownReferences(steps: AgentToolCall[], entities: GuildEntities): UnknownReference[] {
  const channels = new Set(entities.channels.map((c) => c.id))
  const roles = new Set(entities.roles.map((r) => r.id))
  const problems: UnknownReference[] = []
  steps.forEach((step, index) => {
    const args = (step.arguments ?? {}) as Record<string, unknown>
    const check = (kind: "channel" | "role", value: unknown) => {
      if (typeof value !== "string" || !value) return
      const known = kind === "channel" ? channels : roles
      if (!known.has(value)) problems.push({ step: index + 1, tool: step.tool, kind, id: value })
    }
    check("channel", args.channel_id)
    check("role", args.role_id)
    if (step.tool === "discord_set_channel_permission" || step.tool === "discord_delete_channel_permission") {
      if (args.target_type === "role") check("role", args.target_id)
    }
  })
  return problems
}

export function unknownReferenceMessage(problems: UnknownReference[]): string {
  const lines = problems.slice(0, 4).map((p) => `step ${p.step} refers to a ${p.kind} (${p.id}) that is not in your server`)
  return (
    `I couldn't turn that into a safe plan: ${lines.join("; ")}. ` +
    "Tell me the exact channel or role name as it appears in Discord (or paste its ID), and I'll try again."
  )
}

// ---- Name → ID resolution -----------------------------------------------------------------------------------
//
// Plans can come from the on-device model, which has never seen the server: it can only write the names the
// person used ("#general", "admin", "@spammer"). Before a run starts, every Discord ID argument that is not
// already a snowflake is matched against the live server — exact name only, never a guess. Anything that does
// not match exactly one channel, role or member becomes a question instead of a mid-run failure.

const SNOWFLAKE = /^\d{17,20}$/

export interface UnresolvedReference {
  step: number
  tool: string
  arg: string
  value: string
}

type IdKind = "channel" | "role" | "user"

function lookupId(kind: IdKind, raw: string, entities: GuildEntities): string | null {
  const wanted = raw.trim().replace(/^#/, "").replace(/^@/, "").toLowerCase()
  if (!wanted) return null
  const lists =
    kind === "channel" ? [entities.channels] : kind === "role" ? [entities.roles] : [entities.members, entities.bans]
  for (const list of lists) {
    const exact = list.filter((e) => e.name.toLowerCase() === wanted)
    if (exact.length === 1) return exact[0].id
    if (exact.length > 1) return null // ambiguous — never guess which one was meant
  }
  return null
}

const ID_ARGS: Record<string, IdKind> = {
  channel_id: "channel",
  role_id: "role",
  user_id: "user",
}

export function resolvePlanReferences(
  steps: AgentToolCall[],
  entities: GuildEntities,
): { steps: AgentToolCall[]; unresolved: UnresolvedReference[] } {
  const unresolved: UnresolvedReference[] = []
  const resolved = steps.map((step, index) => {
    if (!step.tool.startsWith("discord_")) return step
    const args = { ...(step.arguments ?? {}) } as Record<string, unknown>
    let changed = false
    const fix = (arg: string, kind: IdKind) => {
      const value = args[arg]
      if (typeof value !== "string" || !value.trim() || SNOWFLAKE.test(value.trim())) return
      const id = lookupId(kind, value, entities)
      if (id) {
        args[arg] = id
        changed = true
      } else {
        unresolved.push({ step: index + 1, tool: step.tool, arg, value: value.slice(0, 60) })
      }
    }
    for (const [arg, kind] of Object.entries(ID_ARGS)) {
      if (arg in args) fix(arg, kind)
    }
    if ("target_id" in args) {
      fix("target_id", args.target_type === "role" ? "role" : "user")
    }
    return changed ? { ...step, arguments: args } : step
  })
  return { steps: resolved, unresolved }
}

export function unresolvedReferenceMessage(problems: UnresolvedReference[]): string {
  const lines = problems
    .slice(0, 4)
    .map((p) => `step ${p.step} (${p.tool}) — "${p.value}" does not match exactly one channel, role or member`)
  const memberNote = problems.some((p) => p.arg === "user_id" || p.arg === "target_id")
    ? " Only the first 100 members are known — for anyone else, paste their user ID (Discord: right-click → Copy User ID)."
    : ""
  return `I couldn't match these names on your server: ${lines.join("; ")}.${memberNote}`
}

// id -> readable name, for approval cards.
export function nameMap(entities: GuildEntities): Record<string, string> {
  const names: Record<string, string> = {}
  for (const c of entities.channels) names[c.id] = `#${c.name}`
  for (const r of entities.roles) names[r.id] = `role ${r.name}`
  for (const m of entities.members) names[m.id] = `@${m.name}`
  for (const b of entities.bans) names[b.id] ??= `@${b.name} (banned)`
  return names
}

// Blueprint run inputs use the same name-shaped Discord references as plan steps ("#general",
// "@user"), but keyed by input name instead of tool argument. Only unambiguous Discord-bound names
// are mapped — "channel" alone is left alone because several blueprints use it for Slack channels,
// where a leading "#" is already the correct format and Discord resolution would corrupt it.
const BLUEPRINT_ID_INPUTS: Record<string, IdKind | ((inputs: Record<string, unknown>) => IdKind)> = {
  channel_id: "channel",
  discord_channel_id: "channel",
  role_id: "role",
  user_id: "user",
  target_id: (inputs) => (inputs.target_type === "role" ? "role" : "user"),
}

export function resolveBlueprintInputs(
  inputs: Record<string, unknown>,
  entities: GuildEntities,
): { inputs: Record<string, unknown>; unresolved: string[] } {
  const out = { ...inputs }
  const unresolved: string[] = []
  for (const [name, kindOrFn] of Object.entries(BLUEPRINT_ID_INPUTS)) {
    const value = out[name]
    if (typeof value !== "string" || !value.trim() || SNOWFLAKE.test(value.trim())) continue
    const kind = typeof kindOrFn === "function" ? kindOrFn(out) : kindOrFn
    const id = lookupId(kind, value, entities)
    if (id) out[name] = id
    else unresolved.push(`${name}="${value.slice(0, 60)}"`)
  }
  return { inputs: out, unresolved }
}
