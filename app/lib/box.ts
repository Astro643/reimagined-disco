import type { Sandbox as ModalSandbox } from "modal"

import {
  modalCreateSandbox,
  modalExec,
  modalFindRunning,
  modalTerminate,
  modalWriteFile,
} from "./box-modal.ts"
import { addSandboxSeconds } from "./db.ts"
import { kvDel, kvGet, kvSet } from "./store.ts"
import { creditBalances, debitCredits } from "./credits.ts"
import type { PlanKind } from "./tier.ts"

const STEP_TIMEOUT_MS = 120_000
const BOX_KEY = (runId: string) => `box:${runId}`
// The whole run id: a short prefix could collide with another run's sandbox and attach to it.
const BOX_NAME = (runId: string) => `run-${runId}`

export interface BoxRunResult {
  ok: boolean
  output: string
}

interface RunBox {
  id: string
  name: string
  sandbox: ModalSandbox
  // True when this run had a sandbox earlier that was taken away, so files from earlier commands are gone.
  reset: boolean
}

const hadBox = new Set<string>()

// Free-plan boxes can only reach package registries and common code hosts. Each entry is a domain suffix,
// so subdomains (for example objects.githubusercontent.com) match too. Extra suffixes can be added without
// a deploy through FREE_BOX_ALLOWED_DOMAINS (comma-separated).
const FREE_EGRESS_SUFFIXES = [
  "npmjs.org",
  "npmjs.com",
  "nodejs.org",
  "github.com",
  "githubusercontent.com",
  "pypi.org",
  "pythonhosted.org",
  "debian.org",
  "ubuntu.com",
]

const extraEgress = (process.env.FREE_BOX_ALLOWED_DOMAINS ?? "")
  .split(",")
  .map((d) => d.trim().toLowerCase())
  .filter(Boolean)

// The sandbox bridge (run-bridge.ts) needs free boxes to reach this app's own host —
// the only non-registry destination they get besides the env-configured extras.
const appHost = (() => {
  try {
    return new URL(process.env.BETTER_AUTH_URL ?? "").hostname.toLowerCase()
  } catch {
    return ""
  }
})()

interface BoxOptions {
  // Locks outbound traffic down to package registries and code hosts (Free plan).
  restrictEgress?: boolean
}

const clip = (s: string, max = 6000) => (s.length > max ? s.slice(0, max) + "…" : s)

// True when the failure is the sandbox provider itself — capacity, its spend cap, or transport — rather than the
// person's credits or their command. Those get a distinct message so the model never tells the user their balance
// is the problem when it is not.
function boxInfraError(error: unknown): boolean {
  const msg = String((error as Error)?.message ?? error)
  return /RESOURCE_EXHAUSTED|spend limit|UNAVAILABLE|DEADLINE_EXCEEDED|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|network error/i.test(msg)
}

const BOX_UNAVAILABLE =
  "The sandbox computer is temporarily unavailable — the compute provider refused the request or could not be reached " +
  "(a capacity or spend limit on our side, NOT the person's compute credits; their balance is fine). " +
  "Tell the user the computer is temporarily unavailable and to try again later, and continue the task without the shell if you can."

// One persistent sandbox per run, used by the sandbox_exec tool. Modal creates sandboxes in ~0.1s, so the sandbox
// name (also stored in Postgres) plus a fromName lookup covers both re-attaching after a restart and re-attaching
// after Modal's idle timeout reaped the box. The box holds no secrets. The network allowlist is fixed when the box
// is first created.
async function getOrCreateBox(runId: string, opts?: BoxOptions): Promise<RunBox> {
  const name = BOX_NAME(runId)
  const stored = await kvGet<string>(BOX_KEY(runId))
  const lookup = stored ?? name
  const existing = await modalFindRunning(lookup)
  if (existing) {
    hadBox.add(runId)
    return { id: existing.sandboxId, name: lookup, sandbox: existing, reset: false }
  }

  const reset = hadBox.has(runId)
  const sandbox = await modalCreateSandbox(name, {
    allowlist: opts?.restrictEgress
      ? [...FREE_EGRESS_SUFFIXES, ...extraEgress, ...(appHost ? [appHost] : [])]
      : undefined,
    runTag: runId.slice(0, 8),
  })
  hadBox.add(runId)
  // The stored name equals BOX_NAME(runId), so this is only a lookup hint — expiring it is safe
  // (an expired row falls back to the same deterministic name) and keeps goal_kv bounded.
  await kvSet(BOX_KEY(runId), name, { ex: 7 * 24 * 60 * 60 })
  return { id: sandbox.sandboxId, name, sandbox, reset }
}

async function runBoxCommand(box: RunBox, command: string, timeoutMs = STEP_TIMEOUT_MS): Promise<BoxRunResult> {
  try {
    const out = await modalExec(box.sandbox, command, timeoutMs)
    return { ok: out.ok, output: clip(out.output || (out.ok ? "" : "Command failed.")) }
  } catch (error) {
    return { ok: false, output: boxInfraError(error) ? BOX_UNAVAILABLE : clip(String((error as Error)?.message ?? error), 2000) }
  }
}

async function deleteRunBox(runId: string) {
  const name = await kvGet<string>(BOX_KEY(runId))
  if (!name) return
  await kvDel(BOX_KEY(runId)).catch(() => {})
  await modalTerminate(name)
}

// Runs one shell command for a run: refuses it when the person's compute credits are used up, runs the command
// in the run's own sandbox (created on first use), then charges the seconds it took (1¢/second, debited after
// the fact since the duration is only known then — the pre-check above is what keeps an empty balance from
// running commands). The operator's API key is not charged.
export async function execInRunBox(
  runId: string,
  userId: string,
  plan: PlanKind | "operator",
  command: string,
  timeoutMs: number,
): Promise<BoxRunResult> {
  if (plan !== "operator") {
    try {
      const balance = await creditBalances(userId, plan)
      if (balance.weekCents <= 0 || balance.monthCents <= 0) {
        return {
          ok: false,
          output: "Compute credits are used up for this cycle — they refill weekly and monthly. Continue without the shell, or give the user what you have.",
        }
      }
    } catch (error) {
      console.error("[box] credit check failed:", error) // fail open: a database blip should not stop a task
    }
  }
  const started = Date.now()
  try {
    const box = await getOrCreateBox(runId, { restrictEgress: plan === "free" })
    const result = await runBoxCommand(box, command, timeoutMs)
    return box.reset
      ? { ...result, output: `[A fresh sandbox was started because the previous one was reclaimed; files from earlier commands are gone.]\n${result.output}` }
      : result
  } catch (error) {
    if (boxInfraError(error)) return { ok: false, output: BOX_UNAVAILABLE }
    throw error
  } finally {
    if (plan !== "operator") {
      const seconds = Math.max(1, Math.ceil((Date.now() - started) / 1000))
      void addSandboxSeconds(userId, seconds).catch(() => {})
      // The balance can be drained between the pre-check and now (or by a manual adjustment): charge what is
      // left rather than letting the command run free. The window for that is a few seconds on a single instance.
      void debitCredits(userId, plan, seconds, "sandbox_exec", runId)
        .then(async (debit) => {
          if (debit.ok) return
          const cents = Math.min(debit.weekLeft, debit.monthLeft)
          if (cents > 0) await debitCredits(userId, plan, cents, "sandbox_exec", runId).catch(() => {})
        })
        .catch(() => {})
    }
  }
}

// Copies the person's attached text files into the run's sandbox (creating it if needed). Returns the paths that were
// written. The files live only as long as the box does.
export async function putFilesInBox(
  runId: string,
  files: { path: string; content: string }[],
  opts?: BoxOptions,
): Promise<string[]> {
  const box = await getOrCreateBox(runId, opts)
  const written: string[] = []
  for (const file of files) {
    if (await modalWriteFile(box.sandbox, file.path, file.content).catch(() => false)) written.push(file.path)
  }
  return written
}

// The run is over: remove its sandbox.
export async function endRunBox(runId: string) {
  hadBox.delete(runId)
  await deleteRunBox(runId)
}

// Eagerly create the run's sandbox at run start so the first sandbox_exec finds a warm box instead of paying
// create latency. Modal reaps it after its idle timeout if the run never touches the shell.
export async function warmRunBox(runId: string, opts?: BoxOptions) {
  try {
    await getOrCreateBox(runId, opts)
  } catch (error) {
    console.warn("[box] warm-up failed:", error)
  }
}
