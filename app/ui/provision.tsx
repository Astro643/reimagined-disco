import { clientEntry } from "remix/component"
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
// device ("recovering") — the page marks which via data-provision-mode.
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

export const Provision = clientEntry(import.meta.url, function Provision(handle: Handle) {
  handle.queueTask(() => {
    if (handle.signal.aborted) return
    const root = document.querySelector<HTMLElement>("[data-provision-root]")
    if (!root) return

    const part = <T extends HTMLElement = HTMLElement>(selector: string) =>
      root.querySelector<T>(`[data-pv="${selector}"]`)
    const bar = part("bar")
    const title = part("title")
    const text = part("text")
    const hint = part("hint")
    const count = part("count")
    const form = document.getElementById("provision-done") as HTMLFormElement | null
    const stepItems = Array.from(root.querySelectorAll<HTMLElement>("[data-pv-step]"))

    const mode = root.dataset.provisionMode === "recover" ? "recover" : "setup"
    let opening: { title: string; text: string; count: string } = OPENING[mode]
    try {
      if (localStorage.getItem(MODEL_FAILED_KEY) === "1") opening = RETRY_OPENING
    } catch {}
    const stages: Stage[] = [{ at: 0, title: opening.title, text: opening.text, hint: "" }, ...LATER_STAGES]

    let progress = 0
    let target = 2 // small head start so the bar moves before the first byte lands
    let stage = -1
    let finished = false
    let factIndex = Math.floor(Math.random() * FACTS.length)
    let lastFactAt = 0
    const startedAt = Date.now()
    const MIN_MS = 4000 // never flash by — a cached model still gets a beat of feedback

    const stageIndex = () => {
      let index = 0
      for (let i = 0; i < stages.length; i++) if (progress >= stages[i].at) index = i
      return index
    }

    const stepState = (stepId: string) => {
      const stepAt = STEP_ORDER.indexOf(stepId as (typeof STEP_ORDER)[number])
      const currentStage = stageIndex()
      // workspace is current during stage 0, model during stage 1, ready during stage 2+
      const currentStep = currentStage === 0 ? 0 : currentStage === 1 ? 1 : 2
      if (stepAt < currentStep || finished) return "past"
      if (stepAt === currentStep) return "current"
      return "todo"
    }

    const render = () => {
      const pct = Math.min(100, Math.round(progress))
      if (bar) bar.style.width = `${pct}%`
      if (count) count.textContent = finished ? "Ready" : opening.count

      const index = stageIndex()
      if (index !== stage) {
        stage = index
        const s = stages[index]
        if (title) title.textContent = s.title
        if (text) text.textContent = s.text
        if (hint) {
          hint.textContent = s.hint
          hint.style.display = s.hint ? "" : "none"
        }
      }

      for (const item of stepItems) {
        const id = item.dataset.pvStep ?? ""
        item.dataset.state = stepState(id)
      }

      // During the model-download stage the hint slot rotates Controller facts.
      if (hint && stage === 1 && !finished) {
        const now = Date.now()
        if (now - lastFactAt > 4500) {
          lastFactAt = now
          factIndex = (factIndex + 1) % FACTS.length
        }
        hint.textContent = FACTS[factIndex]
        hint.style.display = ""
      }
    }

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
          render()
          // Brief beat on "ready" before handing off to the Console.
          setTimeout(() => form?.requestSubmit(), 900)
          return
        }
      }
      render()
      setTimeout(tick, 120)
    }

    render()
    tick()
  })

  return () => null
})
