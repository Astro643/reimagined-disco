import { clientEntry, ref } from "remix/component"
import type { Handle } from "remix/component"

import { prefetchLfm3 } from "./ondevice.ts"

// First-run provisioning on /provision: downloads the on-device model for real (LiteRT-LM,
// see ondevice.ts) while the bar fills and the staged messages rotate, then submits the done
// form which marks the device provisioned and opens the Console. The download's byte progress
// drives the bar; the coding model trickles down in packs afterwards, off this screen. A failed
// or unsupported download never blocks anyone — the cloud model covers until on-device lands.

const STEP_ORDER = ["workspace", "model", "ready"] as const

// Facts about Controller that aren't obvious from the UI — one rotates through the 50–94% stage.
const FACTS = [
  "Did you know? Scheduled runs are parsed by plain code, never the model — “every friday at 5pm” just works.",
  "Did you know? Runs never pause to ask questions. Be exact in your request — name the channel, quote the message.",
  "Did you know? Free sandboxes can only reach package registries and code hosts — no general web browsing.",
  "Did you know? I never ping @everyone, @here or roles in messages I send.",
  "Did you know? Your run history and personal data are purged automatically after 30 days.",
  "Did you know? Steps that already ran are never undone — even when you stop a run.",
  "Did you know? A helper subagent can research in parallel, but it can never send, delete or pay for anything.",
  "Did you know? Every final answer is checked by a second critic pass before you see it.",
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
    text: "Recovering your workspace — everything is saved, we're just getting this device ready.",
    count: "Recovering",
  },
} as const

const LATER_STAGES: Stage[] = [
  {
    at: 50,
    title: "Hang on tight",
    text: "Setting up your agent — this runs once on your device.",
    hint: "",
  },
  {
    at: 95,
    title: "Almost there",
    text: "Finishing up your workspace.",
    hint: "",
  },
]

// Set when a model download fails; the next provisioning run opens with a retry message.
const MODEL_FAILED_KEY = "controller-model-failed"
const RETRY_OPENING = {
  title: "Trying to recover again",
  text: "The last download didn't finish — picking up where it left off.",
  count: "Retrying",
}

export interface ProvisionProps {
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
    const MIN_MS = 4000 // never flash by — a cached model still gets a beat of feedback
    const startedAt = Date.now()
    let retried = false
    try {
      retried = localStorage.getItem(MODEL_FAILED_KEY) === "1"
    } catch {}
    if (retried) {
      opening = RETRY_OPENING
      handle.update()
    }
    factIndex = Math.floor(Math.random() * FACTS.length)
    lastFactAt = Date.now()

    // The real download sets the target; the bar eases toward it so it never jumps. The last
    // few percent are reserved for "ready" so finishing always shows the final stage.
    void prefetchLfm3(
      ({ loadedBytes, totalBytes }) => {
        if (handle.signal.aborted) return
        target = Math.min(96, 2 + (loadedBytes / totalBytes) * 94)
      },
      handle.signal,
    ).then((ok) => {
      try {
        if (ok) localStorage.removeItem(MODEL_FAILED_KEY)
        else localStorage.setItem(MODEL_FAILED_KEY, "1")
      } catch {}
      target = 100
    })

    const tick = () => {
      if (handle.signal.aborted) return
      if (!finished) {
        progress += (target - progress) * 0.08
        const ready = progress >= 99.5 && Date.now() - startedAt >= MIN_MS
        if (ready || (target >= 100 && progress >= 99.5)) {
          progress = 100
          finished = true
          handle.update()
          // Brief beat on "ready" before handing off to the Console.
          setTimeout(() => form?.requestSubmit(), 900)
          return
        }
        // During the model-download stage the hint slot rotates Controller facts.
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
    // During the model-download stage the hint slot rotates Controller facts.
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
            <div class="ob-foot">
              <form
                id="provision-done"
                method="post"
                action="/provision/done"
                class="ob-foot-form"
                mix={ref((node) => {
                  form = node as HTMLFormElement
                })}
              >
                <button class="ob-link ob-exit" type="submit" name="action" value="skip">
                  {"Skip setup"}
                </button>
              </form>
            </div>
          </div>
        </div>
      </main>
    )
  }
})
