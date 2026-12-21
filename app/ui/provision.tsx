import { clientEntry } from "remix/component"
import type { Handle } from "remix/component"

// First-run provisioning on /provision: fills the bar and swaps the staged messages as the
// workspace comes up, then submits the done form which marks the account provisioned and opens
// the Console. Progress is simulated for now — the on-device stack downloads in two parts:
// the LFM3-1.7B base model lands here (a LiteRT build; the fine-tuned weights replace it later),
// then the coding model — also a LiteRT build — trickles down in packs in the background until it's needed. When the
// real downloads land, their byte counts feed the same stage thresholds below instead of the timer.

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

    const opening = OPENING[root.dataset.provisionMode === "recover" ? "recover" : "setup"]
    const stages: Stage[] = [{ at: 0, title: opening.title, text: opening.text, hint: "" }, ...LATER_STAGES]

    let progress = 0
    let stage = -1
    let finished = false
    let factIndex = Math.floor(Math.random() * FACTS.length)
    let lastFactAt = 0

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

    // Ease toward 100 with variable speed so it feels like real work, not a linear fake.
    const tick = () => {
      if (handle.signal.aborted) return
      if (!finished) {
        const remaining = 100 - progress
        // Slower near the stage boundaries, faster in the middle.
        const speed = 0.25 + Math.random() * 0.9 + (remaining < 8 ? -0.15 : 0)
        progress = Math.min(100, progress + speed * (0.6 + Math.random() * 0.8))
        if (progress >= 100) {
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
