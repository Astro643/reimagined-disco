// Console view layer, part 1: the run-rows list, empty-state ideas, the chat thread and the
// Discord connect/task panels. These are pure render functions over a context object — all
// state and actions stay in console.tsx, which builds the context once.

import { on, ref } from "remix/component"

import { FINAL, LABELS, fmtSize, stamp, type ChatMsg, type DiscordStatus, type OpItem, type RunStep } from "./shared.ts"

export interface ConsoleViewCtx {
  items: () => OpItem[]
  selectedSessionId: () => string
  cancelling: Set<string>
  approveOp: (item: OpItem, approved: boolean) => void
  cancelOp: (item: OpItem) => void
  setDraft: (value: string) => void
  refresh: () => void
  focusInput: () => void
  messages: () => ChatMsg[]
  chatBusy: () => boolean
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

export function createViews(ctx: ConsoleViewCtx) {
  const stepClass = (s: RunStep) => (s.state === "done" ? "done" : s.state === "failed" ? "fail" : "wait")
  const stepTime = (s: RunStep) =>
    s.ms !== undefined ? `${(s.ms / 1000).toFixed(s.ms < 10000 ? 1 : 0)}s` : s.state === "active" ? "running" : "paused"

  const rows = (list: OpItem[] = ctx.items()) =>
    [...list].reverse().map((item) => {
      const live = !FINAL.has(item.status)
      const inlineApproval = live && item.status === "awaiting_approval" && !!item.runSteps?.some((s) => s.state === "waiting")
      return (
      <article
        key={item.id}
        id={"run-session-" + item.id}
        aria-current={ctx.selectedSessionId() === item.id ? "true" : undefined}
        class={(FINAL.has(item.status) ? "cp-row" : "cp-row is-live") + (ctx.selectedSessionId() === item.id ? " selected" : "")}
      >
        <div>
          {live ? (
            <div class="run-trace cp-trace">
              <div class="rt-head">
                <code class="rt-id">{item.id.slice(0, 8)}</code>
                <span class="rt-goal" title={item.prompt}>{item.prompt}</span>
                <span class="rt-state">
                  <i />
                  {LABELS[item.status] || item.status}
                </span>
              </div>
              <ol class="rt-steps">
                {(item.runSteps ?? []).map((s) => (
                  <li key={s.index} class={stepClass(s)}>
                    <i />
                    <code>{s.tool || "…"}</code>
                    <span>{s.label || s.tool}</span>
                    {s.state === "waiting" && item.approval ? (
                      <div class="rt-actions">
                        <u class={item.approvalPending ? "off" : ""} mix={on("click", () => ctx.approveOp(item, false))}>Reject</u>
                        <b class={item.approvalPending ? "off" : ""} mix={on("click", () => ctx.approveOp(item, true))}>Approve</b>
                      </div>
                    ) : (
                      <em>{stepTime(s)}</em>
                    )}
                  </li>
                ))}
                {item.live === "Thinking…" ? (
                  <li class="wait">
                    <i />
                    <code>thinking</code>
                    <span>choosing the next step</span>
                    <em>…</em>
                  </li>
                ) : null}
                {!item.runSteps?.length ? (
                  <li class="wait">
                    <i />
                    <code>queued</code>
                    <span>waiting for the first step</span>
                    <em>…</em>
                  </li>
                ) : null}
              </ol>
              <div class="rt-log">
                <span>›</span>
                {item.live || (item.status === "awaiting_approval" ? "paused — waiting for your approval" : "working…")} ·{" "}
                {item.stepsDone ?? 0} of 12 done
                <s />
              </div>
              <div class="rt-track" role="progressbar" aria-label="Steps finished" aria-valuemin={0} aria-valuemax={12} aria-valuenow={item.stepsDone ?? 0}>
                {Array.from({ length: 12 }, (_, i) => (
                  <b key={i} class={i < (item.stepsDone ?? 0) ? "on" : i === (item.stepsDone ?? 0) && item.status !== "awaiting_approval" ? "now" : i === (item.stepsDone ?? 0) ? "wait" : ""} />
                ))}
              </div>
            </div>
          ) : (
            <>
              <div class="cp-prompt">{item.prompt}</div>
              <div class="cp-meta">
                <time class="op-time" datetime={new Date(item.ts).toISOString()}>
                  {stamp(item.ts)}
                </time>
              </div>
            </>
          )}
          {item.note ? <div class="cp-note">{item.note}</div> : null}
          {item.outputs?.length ? (
            <div class="cp-output-files" aria-label="Downloadable files">
              {item.outputs.map((file) => (
                <a
                  class="cp-output-file"
                  href={`/api/controller/agent/output/${encodeURIComponent(item.id)}/${encodeURIComponent(file.id)}`}
                  download={file.name}
                >
                  {file.name} <span>{fmtSize(file.size)}</span>
                </a>
              ))}
            </div>
          ) : null}
        </div>
        <div class="cp-side">
          <span class={"badge s-" + (item.status === "running" ? "processing" : item.status)}>
            <i />
            {LABELS[item.status] || item.status}
          </span>
          {item.status === "processing" || item.status === "awaiting_approval" ? (
            <button
              class="op-cancel"
              type="button"
              disabled={ctx.cancelling.has(item.id)}
              title="Cancel this request. Steps that already ran are not undone."
              mix={on("click", () => ctx.cancelOp(item))}
            >
              Cancel
            </button>
          ) : null}
          {item.status === "awaiting_approval" && item.approval && !inlineApproval ? (
            <>
              <span class="cp-approval-label">
                {item.approval.label || item.approval.tool || "An action needs your approval"}
              </span>
              <button
                class="op-cancel"
                type="button"
                disabled={item.approvalPending}
                mix={on("click", () => ctx.approveOp(item, false))}
              >
                Reject
              </button>
              <button
                class="op-cancel op-approve"
                type="button"
                disabled={item.approvalPending}
                mix={on("click", () => ctx.approveOp(item, true))}
              >
                Approve
              </button>
            </>
          ) : null}
        </div>
      </article>
      )
    })

  // Starting points for an empty list. Picking one only fills the box; nothing is sent until the person sends it.
  const emptyView = (title: string, ideas: string[]) => (
    <div class="cp-empty">
      <p class="cp-empty-title">{title}</p>
      <div class="cp-ideas">
        {ideas.map((idea) => (
          <button
            key={idea}
            class="cp-idea"
            type="button"
            mix={on("click", () => {
              ctx.setDraft(idea)
              ctx.refresh()
              ctx.focusInput()
            })}
          >
            {idea}
          </button>
        ))}
      </div>
    </div>
  )

  // The conversation: an ordinary chat. When a message asks for work, the run starts and appears right under it.
  const chatView = () => (
    <div class="cp-chat">
      {ctx.messages().map((m, index) => (
        <div key={index} class={m.role === "user" ? "cp-msg user" : "cp-msg bot"}>
          {m.text}
        </div>
      ))}
      {ctx.chatBusy() ? <div class="cp-msg bot typing">…</div> : null}
    </div>
  )

  const connectView = () => (
    <div class="cp-connect">
      <h3>Discord is optional</h3>
      <p>Use Web Search, Code, and file uploads without connecting a server. Link Discord only for Discord tasks.</p>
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

  return { stepClass, stepTime, rows, emptyView, chatView, connectView, taskView }
}
