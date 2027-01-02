// Console view layer, part 1: the run-rows list, empty-state ideas, the chat thread and the
// Discord connect/task panels. These are pure render functions over a context object — all
// state and actions stay in console.tsx, which builds the context once.

import { on, ref } from "remix/component"

import type { ChatMsg, DiscordStatus } from "./shared.ts"

export interface ConsoleViewCtx {
  setDraft: (value: string) => void
  refresh: () => void
  focusInput: () => void
  messages: () => ChatMsg[]
  chatBusy: () => boolean
  partial: () => string
  statuses: () => { label: string; since: number }[]
  discord: () => DiscordStatus
  setCodeDraft: (value: string) => void
  codeError: () => string
  setCodeError: (value: string) => void
  linking: () => boolean
  setCodeInput: (el: HTMLInputElement | undefined) => void
  linkServer: () => void
  discordLoaded: () => boolean
  discordFailed: () => boolean
  setDiscordFailed: (value: boolean) => void
  setDiscordLoaded: (value: boolean) => void
  loadDiscord: () => void
  unlinkServer: () => void
}

const elapsed = (since: number) => {
  const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

export function createViews(ctx: ConsoleViewCtx) {
  // The conversation: an ordinary chat. When a message asks for work, the run starts and appears right under it.
  const chatView = () => (
    <div class="cp-chat">
      {ctx.messages().map((m, index) => (
        <div key={index} class={m.role === "user" ? "cp-msg user" : "cp-msg bot"}>
          {m.text}
          {m.connect ? (
            <a class="cp-hint-act" href={`/settings/apps/connect?app=${encodeURIComponent(m.connect.slug)}`}>
              {"Connect " + m.connect.name}
            </a>
          ) : null}
        </div>
      ))}
      {ctx.partial() ? <div class="cp-msg bot">{ctx.partial()}</div> : null}
      {(ctx.partial() ? [] : ctx.statuses()).map((status) => (
        <div class="cp-msg bot typing">
          {status.label.replace(/…$/, "")}
          {/* Hidden from screen readers, which would otherwise announce every tick. */}
          <span aria-hidden="true">{" · " + elapsed(status.since)}</span>
        </div>
      ))}
      {ctx.chatBusy() && !ctx.partial() && !ctx.statuses().length ? <div class="cp-msg bot typing">Loading…</div> : null}
    </div>
  )

  const connectView = () => (
    <div class="cp-connect">
      <h3>Discord is optional</h3>
      <p>Only needed for Discord tasks.</p>
      {ctx.discord().configured ? (
        <>
          <p>
            To connect, run <code>/link</code> in your server and enter the code the bot gives you.
          </p>
          <form
            class="cp-code-form"
            autoComplete="off"
            mix={on("submit", (event) => {
              event.preventDefault()
              ctx.linkServer()
            })}
          >
            <input
              class="cp-code"
              type="text"
              placeholder="ABC-DEF"
              maxLength={7}
              aria-label="Link code"
              disabled={ctx.linking()}
              mix={[
                on("input", (event) => {
                  const letters = event.currentTarget.value.replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 6)
                  const formatted = letters.length > 3 ? letters.slice(0, 3) + "-" + letters.slice(3) : letters
                  event.currentTarget.value = formatted
                  ctx.setCodeDraft(formatted)
                  if (ctx.codeError()) {
                    ctx.setCodeError("")
                    ctx.refresh()
                  }
                }),
                ref((node) => {
                  ctx.setCodeInput(node)
                  node.spellcheck = false
                }),
              ]}
            />
            <button class="cp-code-go" type="submit" disabled={ctx.linking()}>
              {ctx.linking() ? "Connecting…" : "Connect"}
            </button>
          </form>
          {ctx.codeError() ? (
            <p class="cp-code-err" role="alert">
              {ctx.codeError()}
            </p>
          ) : null}
          {ctx.discord().invite_url ? (
            <p class="cp-sub">
              Bot not in your server yet?{" "}
              <a href={ctx.discord().invite_url ?? undefined} target="_blank" rel="noopener noreferrer">
                Add it
              </a>
            </p>
          ) : null}
        </>
      ) : (
        <p>Server linking isn't set up on this deployment yet.</p>
      )}
    </div>
  )

  const taskView = () => {
    if (!ctx.discordLoaded()) return <p class="cp-empty">Loading…</p>
    if (ctx.discordFailed()) {
      return (
        <div class="cp-connect">
          <h3>Couldn't load your server</h3>
          <p>Check your connection and try again.</p>
          <form class="cp-code-form" mix={on("submit", (event) => { event.preventDefault(); ctx.setDiscordFailed(false); ctx.setDiscordLoaded(false); ctx.refresh(); ctx.loadDiscord() })}>
            <button class="cp-code-go" type="submit" style={{ padding: "11px 18px" }}>Retry</button>
          </form>
        </div>
      )
    }
    return (
      <>
        {ctx.discord().connected ? (
          <div class="cp-server">
            <i class="cp-dot" aria-hidden="true" />
            <span>Connected to</span>
            <b>{ctx.discord().guild?.name || "your server"}</b>
            <button type="button" mix={on("click", ctx.unlinkServer)}>
              Disconnect
            </button>
          </div>
        ) : (
          connectView()
        )}
      </>
    )
  }

  return { chatView, taskView }
}
