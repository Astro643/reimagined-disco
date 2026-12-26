import { clientEntry, ref } from "remix/component"
import type { Handle } from "remix/component"
import { api, installConsoleCacheGuards } from "./client.ts"
import { consoleCache, CONSOLE_CACHE_PATHS } from "./console/cache.ts"

// /provision warms short-lived, login-scoped list snapshots for the Console.
// It does not download a model or create infrastructure. Failed warmups never block entry.

const STEP_ORDER = ["workspace", "model", "ready"] as const

// Facts about Controller that aren't obvious from the UI — one rotates through the 50–94% stage.
const FACTS = [
  "Recent session summaries, automations and connections are cached briefly on this device. Artifact galleries stay in memory.",
  "Cached lists appear first on your next page, then refresh in the background.",
  "The cache is scoped to your account and login session, and is cleared on sign-out.",
  "Credit balances and live run status still come from the server.",
  "Steps that already ran are not undone when you stop a run.",
]

interface Stage {
  at: number // progress percent at which this stage becomes current
  title: string
  text: string
  hint: string
}

// The first stage differs for a new account ("setting up") vs a returning one on a new
// device ("recovering") — the page marks which via the returning prop.
const OPENING = {
  setup: {
    title: "Getting your workspace ready",
    text: "Setting things up — this only happens once.",
    count: "Setting up",
  },
  recover: {
    title: "Welcome back",
    text: "Loading your workspace data to get this device ready.",
    count: "Recovering",
  },
} as const

const LATER_STAGES: Stage[] = [
  {
    at: 50,
    title: "Hang on tight",
    text: "Loading your sessions, automations, artifacts and connections for quicker navigation.",
    hint: "",
  },
  {
    at: 95,
    title: "Almost there",
    text: "Finishing up your workspace.",
    hint: "",
  },
]

export interface ProvisionProps {
  cacheScope?: string
  email: string
  /** True when the account provisioned before — a new device recovers instead of setting up. */
  returning: boolean
}

export const Provision = clientEntry(import.meta.url, function Provision(handle: Handle<ProvisionProps>) {
  const mode = handle.props.returning ? "recover" : "setup"
  const stages: Stage[] = [{ at: 0, hint: "", ...OPENING[mode] }, ...LATER_STAGES]

  // Render state. Everything here is SSR-safe; browser-only reads happen in the queued task.
  let progress = 0
  let target = 2 // small head start so the bar moves before the first byte lands
  let finished = false
  let factIndex = 0
  let lastFactAt = 0
  let opening: { title: string; text: string; count: string } = OPENING[mode]
  let form: HTMLFormElement | null = null

  const stageIndex = () => {
    let index = 0
    for (let i = 0; i < stages.length; i++) if (progress >= stages[i].at) index = i
    return index
  }

  const stepState = (stepId: string, currentStage: number) => {
    const stepAt = STEP_ORDER.indexOf(stepId as (typeof STEP_ORDER)[number])
    // workspace is current during stage 0, model during stage 1, ready during stage 2+
    const currentStep = currentStage === 0 ? 0 : currentStage === 1 ? 1 : 2
    if (stepAt < currentStep || finished) return "past"
    if (stepAt === currentStep) return "current"
    return "todo"
  }

  handle.queueTask(() => {
    const MIN_MS = 2500 // a beat of feedback even when everything is already cached
    const startedAt = Date.now()
    factIndex = Math.floor(Math.random() * FACTS.length)
    lastFactAt = Date.now()

    // Warm auxiliary lists without letting slow endpoints block entry to the Console.
    installConsoleCacheGuards()
    consoleCache.select(handle.props.cacheScope ?? "")
    let warmDone = false
    const warmController = new AbortController()
    const stopWarmup = () => warmController.abort()
    handle.signal.addEventListener("abort", stopWarmup, { once: true })
    const warmTimeout = setTimeout(stopWarmup, 4000)
    let settled = 0
    void Promise.allSettled(CONSOLE_CACHE_PATHS.map(async (path) => {
      try { await api(path, { signal: warmController.signal, timeout: 4000 }) }
      finally { settled++; target = 10 + Math.round(80 * settled / CONSOLE_CACHE_PATHS.length) }
    })).finally(async () => {
      await consoleCache.flush()
      clearTimeout(warmTimeout)
      handle.signal.removeEventListener("abort", stopWarmup)
      warmDone = true
      target = 100
    })

    const tick = () => {
      if (handle.signal.aborted) return
      if (!finished) {
        progress += (target - progress) * 0.08
        const ready = warmDone && Date.now() - startedAt >= MIN_MS
        if (ready) {
          progress = 100
          finished = true
          handle.update()
          // Brief beat on "ready" before handing off to the Console.
          setTimeout(() => { if (!handle.signal.aborted) form?.requestSubmit() }, 200)
          return
        }
        // During the agent-setup stage the hint slot rotates Controller facts.
        if (stageIndex() === 1 && Date.now() - lastFactAt > 4500) {
          lastFactAt = Date.now()
          factIndex = (factIndex + 1) % FACTS.length
        }
      }
      handle.update()
      setTimeout(tick, 120)
    }

    tick()
  })

  return () => {
    const index = stageIndex()
    const stage = stages[index]
    // During the agent-setup stage the hint slot rotates Controller facts.
    const hint = index === 1 && !finished ? FACTS[factIndex] : stage.hint
    return (
      <main
        class="ob"
        data-ready=""
        data-provision-root=""
        data-provision-user={handle.props.email}
        data-provision-mode={mode}
      >
        <h1 class="sr-only">{"Getting your workspace ready"}</h1>

        <div class="ob-frame ob-frame-solo">
          <div class="ob-box">
            <div class="ob-head">
              <span class="ob-brand">{"Controller"}</span>
              <span class="ob-count" data-pv="count">{finished ? "Ready" : opening.count}</span>
            </div>
            <div class="ob-bar"><i data-pv="bar" style={{ width: `${Math.min(100, Math.round(progress))}%` }} /></div>
            <ol class="ob-steps">
              {STEP_ORDER.map((id) => (
                <li key={id} data-pv-step={id} data-state={stepState(id, index)}>{id === "workspace" ? "Workspace" : id === "model" ? "Agent" : "Ready"}</li>
              ))}
            </ol>
            <h2 class="ob-title" data-pv="title" tabindex={-1}>
              {stage.title}
            </h2>
            <p class="ob-text" data-pv="text">
              {stage.text}
            </p>
            {hint ? <p class="ob-hint" data-pv="hint" aria-live="polite">{hint}</p> : null}
            {/* Submitted programmatically when provisioning finishes. */}
            <form
              id="provision-done"
              method="post"
              action="/provision/done"
              hidden
              mix={ref((node) => {
                form = node as HTMLFormElement
              })}
            />
          </div>
        </div>
      </main>
    )
  }
})
