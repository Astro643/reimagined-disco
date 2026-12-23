import { Frame } from "remix/component"
import type { Handle, RemixNode } from "remix/component"

import { inviteHref, supportHref, supportMail } from "../lib/site-config.ts"
import { routes } from "../routes.ts"
import { Console, type ConsoleViewer } from "./console.tsx"
import { Logo } from "./logo.tsx"
import { NavProgress } from "./nav-progress.tsx"
import { CONSOLE_PATH } from "./paths.ts"

export const PREFETCH = { "data-rmx-prefetch": "intent" } as const

/** Marks a link that opens the Console overlay. The href stays as the fallback when scripts are off. */
export const CONSOLE = { "data-open-console": "true" } as const

function FootLinks() {
  return () => (
    <>
      <nav class="foot-links" aria-label="Footer">
        <a href="/docs" {...PREFETCH}>Docs</a>
        <a href="/about" {...PREFETCH}>About</a>
        <a href="/announcements" {...PREFETCH}>Announcements</a>
        <a href="/privacy" {...PREFETCH}>Privacy</a>
        <a href="/terms" {...PREFETCH}>Terms</a>
        {inviteHref ? <a href={inviteHref}>Add to Discord</a> : null}
        {supportHref ? <a href={supportHref}>Discord server</a> : null}
        {supportMail ? <a href={"mailto:" + supportMail}>{supportMail}</a> : null}
      </nav>
      <p class="legal">© {String(new Date().getFullYear())} Controller. Not affiliated with or endorsed by Discord Inc.</p>
    </>
  )
}

/**
 * Live system status, loaded lazily: the page ships only the fallback, and the browser fetches the frame's HTML
 * once this footer is near the viewport. Each footer (rail on desktop, stage on small screens) names its own frame;
 * the one that is display:none never comes near the viewport, so it never loads.
 */
function StatusFrame(handle: Handle<{ name: string }>) {
  return () => (
    <Frame
      name={handle.props.name}
      src={routes.framesStatus.href()}
      loading="lazy"
      fallback={<div class="status-card pending">Checking status…</div>}
    />
  )
}

export interface LayoutProps {
  children?: RemixNode
  /** Replaces the default text in the left rail (the home page uses this for its headline). */
  rail?: RemixNode
  /** Set by the home page: who is visiting, so the Console can open on the first paint instead of after a round trip. */
  viewer?: ConsoleViewer
  /** Utility pages (settings) leave out the closing call to action. */
  plain?: boolean
}

/** Left rail, tab nav, main content, and Console overlay, shared by every page. */
export function Layout(handle: Handle<LayoutProps>) {
  return () => {
    const { children, rail, viewer, plain } = handle.props
    return (
      <>
        <a class="skip" href="#main">Skip to content</a>
        <header class="topnav">
          <a class="brand" href={CONSOLE_PATH} {...CONSOLE}>
            <Logo />
            Controller
          </a>
          <nav aria-label="Main">
            <a href="/docs" {...PREFETCH}>Docs</a>
            <a href="/about" {...PREFETCH}>About</a>
            <a href="/announcements" {...PREFETCH}>Announcements</a>
          </nav>
          <a class="btn btn-primary btn-sm" href={CONSOLE_PATH} {...CONSOLE} title="Open Console (⌘K)">Open Console</a>
        </header>
        <div class="shell">
          <aside class={rail ? "rail rail-hero" : "rail"}>
            <div class="rail-main">{rail}</div>
            <div class="rail-foot">
              <StatusFrame name="status-rail" />
              <FootLinks />
            </div>
          </aside>
          <div class="stage">
            <main id="main" class="content">{children}</main>
            {plain ? null : (
              <section class="closer" aria-labelledby="closer-h">
                <h2 id="closer-h">
                  <span>Hand it the goal.</span> Watch it get done.
                </h2>
                <div class="cta">
                  <a class="btn btn-primary" href={CONSOLE_PATH} {...CONSOLE}>Open Console</a>
                  <a class="btn" href="/docs" {...PREFETCH}>Read the docs</a>
                </div>
              </section>
            )}
            <div class="stage-foot">
              <StatusFrame name="status-stage" />
              <FootLinks />
            </div>
          </div>
        </div>
        <NavProgress />
        <Console viewer={viewer} />
      </>
    )
  }
}

export function ContactLine() {
  return () => (
    <>
      <a href={"mailto:" + supportMail}>{supportMail}</a>
      {" · "}
      <a href="https://github.com/Astro643">GitHub (@Astro643)</a>
      {supportHref ? (
        <>
          {" · "}
          <a href={supportHref}>Discord support server</a>
        </>
      ) : null}
    </>
  )
}
