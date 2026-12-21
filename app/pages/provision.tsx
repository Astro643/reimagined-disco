import type { Handle } from "remix/component"

import type { PageMeta } from "../lib/page.ts"
import { Provision } from "../ui/provision.tsx"

export const meta: PageMeta = {
  title: "Setting up · Controller",
  robots: "noindex",
  styles: ["/site.css"],
}

export interface ProvisionPageProps {
  email: string
}

export function ProvisionPage(handle: Handle<ProvisionPageProps>) {
  return () => {
    const p = handle.props
    return (
      <>
        <main class="ob" data-ready="" data-provision-root="" data-provision-user={p.email}>
          <h1 class="sr-only">{"Getting your workspace ready"}</h1>

          <div class="ob-frame ob-frame-solo">
            <div class="ob-box">
              <div class="ob-head">
                <span class="ob-brand">{"Controller"}</span>
                <span class="ob-count" data-pv="count">{"Setting up"}</span>
              </div>
              <div class="ob-bar"><i data-pv="bar" /></div>
              <ol class="ob-steps">
                {[
                  ["workspace", "Workspace"],
                  ["model", "Agent model"],
                  ["ready", "Ready"],
                ].map(([id, name]) => (
                  <li key={id} data-pv-step={id}>{name}</li>
                ))}
              </ol>
              <h2 class="ob-title" data-pv="title" tabindex={-1}>{"Getting your workspace ready"}</h2>
              <p class="ob-text" data-pv="text">
                {"Setting things up — this only happens once."}
              </p>
              <p class="ob-hint" data-pv="hint" aria-live="polite" />
              <div class="ob-foot">
                <form id="provision-done" method="post" action="/provision/done" class="ob-foot-form">
                  <button class="ob-link ob-exit" type="submit" name="action" value="skip">
                    {"Skip setup"}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </main>
        <Provision />
      </>
    )
  }
}
