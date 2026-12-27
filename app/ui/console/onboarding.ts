// Onboarding: a spotlight glides over the real Console, one line per part. Everything else fades back.
const dock = (label: string) => `.cx-dock-item[aria-label^="${label}"]`
// [target, title, line, open the page while explaining it]
const STEPS: [string, string, string, boolean?][] = [
  [".cx-composer", "Message box", "Type what you want to know or get done."],
  [".cx-modes", "Chat and Code", "Chat answers and acts; Code runs tasks in a sandbox."],
  [dock("New session"), "New session", "Start a fresh conversation."],
  [dock("Search workspace"), "Search workspace", "Find saved conversations and files.", true],
  [dock("Automations"), "Automations", "Schedule tasks, then pause or edit them.", true],
  [dock("Artifacts"), "Artifacts", "Download the files your runs created.", true],
  [dock("Connectors"), "Connectors and skills", "Link your apps, or equip a skill.", true],
  [dock("Sessions"), "Sessions", "Reopen past conversations and runs.", true],
  [dock("Settings"), "Account", "Manage your account and data."],
  [".cx-usage", "Usage", "See the AI credits you have left."],
  ['.cx-top [aria-label="Menu"]', "Menu", "Plans, docs and your cookie choice."],
]

export function startOnboarding(done: () => void, signal?: AbortSignal) {
  const steps = STEPS.filter(([selector]) => document.querySelector(selector))
  if (document.querySelector(".ob-layer") || !steps.length) return done()
  const layer = document.createElement("div")
  layer.className = "ob-layer"
  layer.innerHTML = `<div class="ob-spot"></div><div class="ob-tip" role="dialog" aria-modal="true" aria-label="Onboarding" aria-live="polite"><small></small><h2></h2><p></p><div><button type="button" data-skip>Skip</button><button type="button" data-next></button></div></div>`
  // Inside the Console, so it shares its type.
  ;(document.querySelector(".cx") ?? document.body).append(layer)
  const $ = <T extends HTMLElement = HTMLElement>(q: string) => layer.querySelector<T>(q)!
  const spot = $(".ob-spot"), tip = $(".ob-tip"), next = $<HTMLButtonElement>("[data-next]")
  const listeners = new AbortController()
  let index = 0
  let sessionsOpened = false

  const place = () => {
    const box = document.querySelector(steps[index]![0])?.getBoundingClientRect()
    if (!box) return
    const pad = 6
    Object.assign(spot.style, { left: `${box.left - pad}px`, top: `${box.top - pad}px`, width: `${box.width + pad * 2}px`, height: `${box.height + pad * 2}px` })
    const left = Math.max(12, Math.min(box.left + box.width / 2 - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 12))
    const top = box.top > innerHeight / 2 ? box.top - tip.offsetHeight - 18 : box.bottom + 18
    Object.assign(tip.style, { left: `${left}px`, top: `${Math.max(12, Math.min(top, innerHeight - tip.offsetHeight - 12))}px` })
  }
  const closeSessions = () => {
    if (sessionsOpened) document.querySelector<HTMLElement>(dock("Sessions"))?.click()
    sessionsOpened = false
  }
  const show = () => {
    const [selector, title, line, open] = steps[index]!
    closeSessions()
    if (open) {
      document.querySelector<HTMLElement>(selector)?.click()
      sessionsOpened = selector === dock("Sessions")
    }
    $("small").textContent = `${index + 1} of ${steps.length}`
    $("h2").textContent = title
    $("p").textContent = line
    next.textContent = index === steps.length - 1 ? "Finish" : "Next"
    place()
    next.focus()
  }
  const timer = setInterval(place, 250) // follows the layout as a page settles
  const finish = () => {
    clearInterval(timer)
    listeners.abort()
    closeSessions()
    layer.remove()
    done()
  }
  // Clicks stay here, so the Console doesn't treat them as clicks outside its panels.
  layer.addEventListener("click", (event) => event.stopPropagation())
  next.addEventListener("click", () => { if (++index < steps.length) show(); else finish() })
  $("[data-skip]").addEventListener("click", finish)
  addEventListener("resize", place, { signal: listeners.signal })
  addEventListener("keydown", (event) => { if (event.key === "Escape") { event.stopPropagation(); finish() } }, { capture: true, signal: listeners.signal })
  signal?.addEventListener("abort", finish, { once: true, signal: listeners.signal })
  show()
}
