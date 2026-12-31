// Scheduled-run sweeper. Runs every minute from server.ts: claims each due schedule
// (the claim itself advances next_run_at, so a crash mid-fire never double-runs),
// builds a fresh plan with the same pipeline the Console preview uses, and starts
// the run inside the person's compute-credit balance. Free users get scheduled runs too —
// the cap and the free tool restrictions still apply inside the run itself.

import { appsForPlanning } from "./composio-config.ts";
import { generateAgentPlan } from "./agent.ts";
import { PREMIUM_TOOLS } from "./agent-tools.ts";
import { discordLinkFor, dueSchedules, getPlanInfo, type ScheduleRow } from "./db.ts";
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
import { beginScheduleAttempt, finishScheduleAttempt as finishClaimedAttempt, recoverPlanningScheduleAttempts, ownedSchedule, claimScheduleAttempt, claimScheduledAttempt, queuedScheduleAttempts, createScheduledAgentRun } from "./workspace-store.ts";

const specOf = (row: ScheduleRow): ScheduleSpec => ({
  kind: (row.kind === "weekly" || row.kind === "weekdays" || row.kind === "interval" ? row.kind : "daily") as ScheduleSpec["kind"],
  runAt: row.run_at ?? "09:00",
  weekday: row.weekday ?? undefined,
  intervalMinutes: row.interval_minutes ?? undefined,
});

async function executeSchedule(row: ScheduleRow, attemptId: string) {
  const planningToken = crypto.randomUUID();
  const finishScheduleAttempt = (id: string, userId: string, status: string, detail: string | null = null) =>
    finishClaimedAttempt(id,userId,status,detail,null,null,planningToken);
  // A failed/ambiguous claim must not finalize another worker's live attempt.
  try { if (!(await claimScheduleAttempt(attemptId,row.user_id,planningToken))) return; }
  catch (error) { console.error(`[schedule] ${row.id}: claim outcome unknown`,error); return; }
  try {
    const info = await getPlanInfo(row.user_id);
    const kind = info ? planKind({ plan: info.plan, trialEndsAt: info.trialEndsAt }) : null;
    if (!kind) { await finishScheduleAttempt(attemptId,row.user_id,"skipped","Choose an active plan before running this automation."); return; }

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
    if (!(await ownedSchedule(row.user_id,row.id))) { await finishScheduleAttempt(attemptId,row.user_id,"skipped","This automation was removed before it could start."); return; }
    if (result.type === "blueprint") {
      // The schedule's prompt matched a saved automation: run the real DAG (same gating and input
      // resolution as a Console-triggered blueprint run).
      const entities = guildId ? await fetchGuildEntities(guildId).catch(() => null) : null;
      const resolveInputs: BlueprintInputResolver | undefined = entities
        ? async (inputs) => resolveBlueprintInputs(inputs, entities)
        : undefined;
      const started = await startBlueprintRun({
        userId: row.user_id,
        scheduleAttemptId: attemptId,
        schedulePlanningToken: planningToken,
        key: result.key,
        inputs: result.inputs,
        ctx: { userId: row.user_id, guildId, plan: kind === "free" ? "free" : "trial", free: kind === "free" },
        resolveInputs,
      });
      if (!started.ok) await finishScheduleAttempt(attemptId,row.user_id,"failed",started.detail);
      return;
    }
    if (result.type !== "plan") { await finishScheduleAttempt(attemptId,row.user_id,"skipped","The request did not produce an executable plan."); return; }

    // Same reference resolution the execute endpoint applies to model-written plans.
    let plan = result;
    if (plan.steps.some((step) => step.tool.startsWith("discord_")) && guildId) {
      const entities = await fetchGuildEntities(guildId).catch(() => null);
      if (entities) {
        const resolved = resolvePlanReferences(plan.steps, entities);
        if (resolved.unresolved.length || findUnknownReferences(resolved.steps, entities).length) {
          await finishScheduleAttempt(attemptId,row.user_id,"skipped","Some referenced channels or roles could not be resolved.");
          return;
        }
        plan = { ...plan, steps: resolved.steps };
      }
    }

    const runId = crypto.randomUUID();
    // No daily run cap — compute credits meter the run's spend in real time instead.
    await createScheduledAgentRun(attemptId,row.user_id,runId,plan.prompt,plan,planningToken);
    startAgentRun(runId);
    console.log(`[schedule] ${row.id}: started run ${runId} for user ${row.user_id}`);
  } catch (error) {
    console.error(`[schedule] ${row.id} failed:`, error);
    await finishScheduleAttempt(attemptId,row.user_id,"failed","Could not start this automation. Please try again.").catch(() => {});
  }
}

// Starting manually does not advance next_run_at or last_run_at.
export async function queueScheduleRun(row: ScheduleRow, requestKey: string, trigger: "manual" | "scheduled", background = true) {
  const attempt = await beginScheduleAttempt(row, requestKey, trigger)
  if (background) void executeSchedule(row, attempt.id)
  else await executeSchedule(row, attempt.id)
  return attempt.id
}

async function fireSchedule(row: ScheduleRow) {
  const spec = specOf(row)
  const attemptId = await claimScheduledAttempt(row,nextRunAt(spec,row.tz))
  if (attemptId) await executeSchedule(row,attemptId)
}

// One sweep pass. Errors on a single schedule never stop the others.
export async function sweepSchedules() {
  await recoverPlanningScheduleAttempts();
  for (const row of await queuedScheduleAttempts()) await executeSchedule(row,row.attempt_id);
  const due = await dueSchedules();
  for (const row of due) {
    await fireSchedule(row).catch((error) => console.error(`[schedule] ${row.id} crashed:`, error));
  }
}
