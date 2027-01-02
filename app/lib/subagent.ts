// Subagent ("helper") support. Helpers are chosen by the MODEL, never the runner: a "delegate"
// turn hands a self-contained brief to a nested agent loop. The helper gets its own
// context, may add follow-up steps inside a small turn budget, and returns a short summary —
// so the parent spends fewer turns and less context on chunky work.
//
// Rules:
// - Helpers inherit the run's plan and tool toggles, and may use the same tools the parent
//   has — reads, writes, sends and deletes — scoped to what the brief asks for. The brief is
//   the contract: a helper does the job it was given, nothing more.
// - Per-run cap and per-day cap, a small turn budget, and depth 1: a helper's loop cannot spawn helpers.
// - If the helper cannot produce a summary (model error, turn budget exhausted), the caller reports
//   the failure in-band and the parent continues with its own tools.

import type { AgentToolCall } from "./agent-tools.ts";

const envInt = (name: string, fallback: number) => {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
};

// Turn budget inside the helper loop (each turn is one model call).
export const SUBAGENT_MAX_TURNS = envInt("SUBAGENT_MAX_TURNS", 6);
// Caps: helpers per run, and per user per day. Both env-tunable like the other tier limits.
export const SUBAGENT_MAX_PER_RUN = envInt("SUBAGENT_MAX_PER_RUN", 2);
export const SUBAGENT_DAILY_LIMIT = envInt("TRIAL_SUBAGENTS_PER_DAY", 20);

// Same helper contract as subagentBrief, but the job comes from the model's own
// "delegate" turn instead of a runner-picked call cluster:
// the instruction is a self-contained brief, not pre-resolved calls. The helper may
// use any tool the run has — the brief decides whether the job is research-only or
// includes writes, sends or deletes.
export function subagentDelegateBrief(planPrompt: string, instruction: string): string {
  return [
    "You are a subagent inside a Controller run. The main agent handed you one job.",
    "",
    `Overall goal: ${planPrompt}`,
    "",
    `Job: ${instruction}`,
    "",
    "Rules: use only tools listed as available in your system instructions, and do whatever the job requires — reads, writes, sends or deletes — staying within the job's scope. Never do more than the brief asks. Web search and research do not require Browser. Run the steps the job needs, then finish.",
    'When done, finish with {"type":"final","answer": ...} — a concise summary of the findings the main agent needs (names, IDs, key facts), under 1200 characters. No prose outside the JSON.',
  ].join("\n");
}

export function subagentLabel(calls: AgentToolCall[]): string {
  const tools = [...new Set(calls.map((c) => c.tool))];
  const names = tools.map((t) => t.replace(/^discord_/, "").replace(/^sandbox_/, "").replace(/_/g, " "));
  return `Subagents: ${names.join(", ")} (${calls.length} lookups)`;
}

// Daily counter key — one row per user per UTC day in goal_kv, same store the sandbox warm keys use.
export function subagentDailyKey(userId: string, now = new Date()): string {
  return `subagents:${userId}:${now.toISOString().slice(0, 10)}`;
}
