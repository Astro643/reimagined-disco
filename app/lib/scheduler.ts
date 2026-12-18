// Scheduled-run sweeper. Runs every minute from server.ts: claims each due schedule
// (the claim itself advances next_run_at, so a crash mid-fire never double-runs),
// builds a fresh plan with the same pipeline the Console preview uses, and starts
// the run inside the person's compute-credit balance. Free users get scheduled runs too —
// the cap and the free tool restrictions still apply inside the run itself.

import { appsForPlanning } from "./composio-config.ts";
import { generateAgentPlan } from "./agent.ts";
import { PREMIUM_TOOLS } from "./agent-tools.ts";
import { claimSchedule, createRun, discordLinkFor, dueSchedules, getPlanInfo, type ScheduleRow } from "./db.ts";
import { fetchGuildEntities } from "./fastlane.ts";
import {
  findUnknownReferences,
  resolveBlueprintInputs,
  resolvePlanReferences,
  unresolvedReferenceMessage,
  unknownReferenceMessage,
} from "./plan-check.ts";
import * as dagStore from "./dag-store.ts";
import { startBlueprintRun, type BlueprintInputResolver } from "./dag-runner.ts";
import { startAgentRun } from "./runner.ts";
import { nextRunAt, type ScheduleSpec } from "./schedules.ts";
import { planKind } from "./tier.ts";

const specOf = (row: ScheduleRow): ScheduleSpec => ({
  kind: row.kind === "weekly" ? "weekly" : "daily",
  runAt: row.run_at,
  weekday: row.weekday ?? undefined,
});

async function fireSchedule(row: ScheduleRow) {
  const spec = specOf(row);
  // Claim first: the UPDATE only succeeds for the sweeper that moves next_run_at forward.
  if (!(await claimSchedule(row.id, row.next_run_at, nextRunAt(spec, row.tz)))) return;

  try {
    const info = await getPlanInfo(row.user_id);
    const kind = info ? planKind({ plan: info.plan, trialEndsAt: info.trialEndsAt }) : null;
    if (!kind) return; // no plan in force — the schedule stays but nothing runs

    const discordConnected = Boolean(await discordLinkFor(row.user_id).catch(() => null));
    const guildId = discordConnected
      ? (await discordLinkFor(row.user_id).catch(() => null))?.guild_id ?? null
      : null;
    // Deterministic route first: a confident blueprint match skips the planner model call (and
    // its charge) entirely. Ambiguous prompts fall through to the model as before.
    const route = await dagStore.matchBlueprintRoute(row.user_id, row.prompt).catch(() => null);
    const routeUsable =
      route !== null && !(kind === "free" && route.definition.nodes.some((n) => PREMIUM_TOOLS.has(n.tool)));
    const result = routeUsable
      ? {
          type: "blueprint" as const,
          prompt: row.prompt,
          summary: route.name,
          key: route.key,
          inputs: route.inputs,
        }
      : await generateAgentPlan(row.prompt, {
          discordConnected,
          plan: kind === "free" ? "free" : "full",
          apps: await appsForPlanning(row.user_id, kind),
          credits: { userId: row.user_id, plan: kind },
          guildEntities: guildId ? () => fetchGuildEntities(guildId) : undefined,
          blueprints: await dagStore.blueprintCatalogForPrompt(row.user_id, row.prompt).catch(() => undefined),
        });
    if (result.type === "blueprint") {
      // The schedule's prompt matched a saved automation: run the real DAG (same gating and input
      // resolution as a Console-triggered blueprint run).
      const entities = guildId ? await fetchGuildEntities(guildId).catch(() => null) : null;
      const resolveInputs: BlueprintInputResolver | undefined = entities
        ? async (inputs) => resolveBlueprintInputs(inputs, entities)
        : undefined;
      const started = await startBlueprintRun({
        userId: row.user_id,
        key: result.key,
        inputs: result.inputs,
        ctx: { userId: row.user_id, guildId, plan: kind === "free" ? "free" : "trial", free: kind === "free" },
        resolveInputs,
      });
      if (started.ok) console.log(`[schedule] ${row.id}: started blueprint run ${started.run.id} (${result.key})`);
      else console.warn(`[schedule] ${row.id}: blueprint "${result.key}" refused: ${started.detail}`);
      return;
    }
    if (result.type !== "plan") return; // the model answered instead of planning — nothing to run

    // Same reference resolution the execute endpoint applies to model-written plans.
    let plan = result;
    if (plan.steps.some((step) => step.tool.startsWith("discord_")) && guildId) {
      const entities = await fetchGuildEntities(guildId).catch(() => null);
      if (entities) {
        const resolved = resolvePlanReferences(plan.steps, entities);
        if (resolved.unresolved.length || findUnknownReferences(resolved.steps, entities).length) {
          console.warn(`[schedule] ${row.id}: plan references no longer resolve; skipping`);
          return;
        }
        plan = { ...plan, steps: resolved.steps };
      }
    }

    const runId = crypto.randomUUID();
    // No daily run cap — compute credits meter the run's spend in real time instead.
    await createRun(runId, row.user_id, "agent", plan.prompt, plan);
    startAgentRun(runId);
    console.log(`[schedule] ${row.id}: started run ${runId} for user ${row.user_id}`);
  } catch (error) {
    console.error(`[schedule] ${row.id} failed:`, error);
  }
}

// One sweep pass. Errors on a single schedule never stop the others.
export async function sweepSchedules() {
  const due = await dueSchedules();
  for (const row of due) {
    await fireSchedule(row).catch((error) => console.error(`[schedule] ${row.id} crashed:`, error));
  }
}
