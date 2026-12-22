// Guests feature: the cookie-consent card, the free-message limit card and the small
// "N messages left" note. Extracted from console.tsx; guest/consent state stays in the
// component and is reached through accessors (the flags change as chats are sent).

import { on } from "remix/component"

import { CHAT_KEY, CONSENT_KEY, GUEST_FREE } from "./shared.ts"

type Consent = "" | "accepted" | "rejected"

interface GuestsDeps {
  getConsent: () => Consent
  setConsent: (value: Consent) => void
  isGuest: () => boolean
  guestOver: () => boolean
  guestLeft: () => number
  loaded: () => boolean
  clearMessages: () => void
  refresh: () => void
  focusInput: () => void
}

export function createGuests(deps: GuestsDeps) {
  const { getConsent, setConsent, isGuest, guestOver, guestLeft, loaded, clearMessages, refresh, focusInput } = deps

  const chooseConsent = (choice: "accepted" | "rejected") => {
    setConsent(choice)
    try {
      localStorage.setItem(CONSENT_KEY, choice)
      // Rejecting means nothing stays on this device, so drop any chat saved earlier.
      if (choice === "rejected") localStorage.removeItem(CHAT_KEY)
    } catch {}
    if (choice === "rejected") {
      clearMessages()
    }
    refresh()
    setTimeout(focusInput, 30)
  }
  const consentCard = () => (
    <section class="cx-guest-card" aria-labelledby="cx-consent-h">
      <h2 id="cx-consent-h">Cookies, before you start</h2>
      <p>
        Essential storage keeps the site working. If you accept, we also set one small cookie (a random id, nothing about
        you) so your {GUEST_FREE} free messages are counted for this browser, and your chat stays on this device. If you
        reject, we set no cookie, keep nothing on your device, and count your messages by network address instead.
      </p>
      <p class="cx-guest-fine">
        Details are in the <a href="/privacy#cookies" target="_blank" rel="noopener">cookie policy</a>.
      </p>
      <div class="cx-guest-actions">
        <button class="cx-btn-dark" type="button" mix={on("click", () => chooseConsent("accepted"))}>Accept</button>
        <button class="cx-btn-line" type="button" mix={on("click", () => chooseConsent("rejected"))}>Reject</button>
      </div>
    </section>
  )
  const limitCard = () => (
    <section class="cx-guest-card" aria-labelledby="cx-limit-h">
      <h2 id="cx-limit-h">You have used your {GUEST_FREE} free messages</h2>
      <p>Create a free account to keep going. You also get runs, connectors, automations and a 30-day Trial with everything.</p>
      <div class="cx-guest-actions">
        <a class="cx-btn-dark" href="/signup">Create a free account</a>
        <a class="cx-btn-line" href="/login">Log in</a>
      </div>
    </section>
  )
  // What a guest sees besides the message box: the cookie choice (until made) or, when the free messages are gone,
  // the sign-up card in place of the message box.
  const guestBlock = () => (isGuest() && guestOver() ? limitCard() : null)
  const guestConsent = () => (isGuest() && loaded() && !getConsent() && !guestOver() ? consentCard() : null)
  const guestNote = () =>
    isGuest() && getConsent() && !guestOver() ? (
      <p class="cx-guest-note">
        {guestLeft()} of {GUEST_FREE} free messages left · <a href="/signup">Create a free account</a> ·{" "}
        <button type="button" mix={on("click", () => { setConsent(""); try { localStorage.removeItem(CONSENT_KEY) } catch {} refresh() })}>
          Cookie choice
        </button>
      </p>
    ) : null

  return { chooseConsent, consentCard, limitCard, guestBlock, guestConsent, guestNote }
}
