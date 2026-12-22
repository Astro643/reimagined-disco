import { clientEntry, navigate } from "remix/component"
import type { Handle } from "remix/component"

import { CONSOLE_PATH } from "./paths.ts"

export const VerificationPoll = clientEntry(import.meta.url, function VerificationPoll(handle: Handle) {
  let message = "Checking for email verification…"

  handle.queueTask(() => {
    let checking = false
    let stopped = false
    let timer = 0
    const stop = () => {
      stopped = true
      window.clearInterval(timer)
    }
    const say = (text: string) => {
      message = text
      if (!handle.signal.aborted) handle.update()
    }
    const check = async () => {
      if (checking || stopped || document.visibilityState === "hidden") return
      checking = true
      try {
        const response = await fetch("/api/controller/verification-status", {
          cache: "no-store",
          headers: { Accept: "application/json" },
        })
        if (response.status === 401) {
          say("Your sign-in has expired. Sign in again to continue.")
          stop()
          return
        }
        if (!response.ok) throw new Error(`Verification status returned ${response.status}`)
        const result = (await response.json()) as { verified?: unknown }
        if (result.verified === true) {
          say("Email verified — opening your Console…")
          stop()
          // ?console=1 is the home page, which mounts a fresh Console that opens on the param.
          void navigate(CONSOLE_PATH).catch(() => window.location.assign(CONSOLE_PATH))
          return
        }
        say("Waiting for email verification. This page will continue automatically.")
      } catch {
        say("We couldn't check your verification just now. We'll try again shortly.")
      } finally {
        checking = false
      }
    }
    timer = window.setInterval(() => void check(), 5_000)
    void check()

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void check()
    }
    document.addEventListener("visibilitychange", onVisibilityChange)
    window.addEventListener(
      "pagehide",
      () => {
        stop()
        document.removeEventListener("visibilitychange", onVisibilityChange)
      },
      { once: true },
    )
  })

  return () => (
    <p class="auth-alt" role="status" aria-live="polite">
      {message}
    </p>
  )
})
