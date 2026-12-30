// Run watching feature: live SSE streams, status polling, approvals, cancellation and the
// "answer lands in chat" announcement. Extracted from console.tsx — all shared state is
// injected through `deps` so the Console component stays the single owner of it.

import { api, reason } from "../client.ts"
import {
  FINAL,
  GIVE_UP_MS,
  MAX_CHAT_ITEMS,
  SESSION_RETRY_MS,
  STREAM_RETRY_MS,
  STREAM_SAFETY_POLL_MS,
  mergeRunStep,
  pollDelay,
  type ChatMsg,
  type OpItem,
  type RunOutput,
} from "./shared.ts"

export interface RunsDeps {
  signal: AbortSignal
  getItems: () => OpItem[]
  patch: (id: string, change: Partial<OpItem>) => void
  save: () => void
  refresh: () => void
  say: (message?: string, isError?: boolean, action?: { label: string; run: () => void } | null) => void
  // Display name for a connector slug ("gmail" -> "Gmail"), for connect suggestions.
  appName: (slug: string) => string
  networkError: () => void
  scrollDown: () => void
  isGuest: () => boolean
  loadCredits: () => void
  creditsStale: () => boolean
  getChatId: () => string
  getMessages: () => ChatMsg[]
  setMessages: (messages: ChatMsg[]) => void
  saveChat: () => void
  syncChat: () => void
  // True when patch() changed items since the last save — poll() skips serializing to
  // localStorage on ticks where nothing actually changed.
  hasUnsavedItems: () => boolean
}

export function createRuns(deps: RunsDeps) {
  const { signal, getItems, patch, save, refresh, say, networkError, scrollDown } = deps
  const streams = new Map<string, EventSource>()
  const polledAt = new Map<string, number>()
  const streamRetryAt = new Map<string, number>()
  const cancelling = new Set<string>()
  let polling = false
  let pausedUntil = 0

  const approveOp = async (item: OpItem, approved: boolean) => {
    if (!item.approval || item.approvalPending) return
    patch(item.id, { approvalPending: true })
    refresh()
    try {
      const r = await api("/api/controller/agent/approve/" + encodeURIComponent(item.id), {
        method: "POST",
        body: { approval_token: item.approval.approval_token, approved },
        signal,
      })
      if (!r.ok) {
        say(reason(r, "Could not submit that decision."), true)
        patch(item.id, { approvalPending: false })
      } else {
        patch(item.id, { status: "processing", approval: undefined, approvalPending: false })
        say("")
      }
      save()
    } catch {
      networkError()
      patch(item.id, { approvalPending: false })
    }
    refresh()
  }

  const cancelOp = async (item: OpItem) => {
    cancelling.add(item.id)
    refresh()
    try {
      const r = await api("/api/controller/agent/cancel/" + encodeURIComponent(item.id), { method: "POST", signal })
      if (r.ok) {
        patch(item.id, { status: "cancelled", note: "" })
        save()
      } else {
        say(reason(r, "Could not cancel."), true)
      }
    } catch {
      networkError()
    }
    cancelling.delete(item.id)
    refresh()
  }

  const closeStream = (id: string) => {
    streams.get(id)?.close()
    streams.delete(id)
  }

  // Opens the live stream for a request that has not finished. Safe to call repeatedly.
  const watch = (item: OpItem) => {
    if (typeof EventSource === "undefined" || FINAL.has(item.status) || streams.has(item.id)) return
    if (Date.now() < (streamRetryAt.get(item.id) ?? 0)) return
    const id = item.id
    const source = new EventSource("/api/controller/agent/stream/" + encodeURIComponent(id))
    streams.set(id, source)

    const change = (next: Partial<OpItem>) => {
      patch(id, next)
      if (!signal.aborted) refresh()
    }
    const parse = (event: Event) => {
      try {
        return JSON.parse((event as MessageEvent<string>).data) as Record<string, unknown>
      } catch {
        return {}
      }
    }
    const text = (value: unknown, max = 120) => (typeof value === "string" ? value.slice(0, max) : "")

    source.addEventListener("snapshot", (event) => {
      const data = parse(event)
      const approval = data.approval as { approval_token?: string; label?: string; tool?: string } | undefined
      change({
        ...(typeof data.status === "string" && !FINAL.has(data.status) ? { status: data.status } : {}),
        ...(approval?.approval_token ? { approval: { approval_token: approval.approval_token, label: approval.label, tool: approval.tool } } : {}),
        stepsDone: typeof data.steps_done === "number" ? data.steps_done : 0,
      })
    })
    source.addEventListener("thinking", () => change({ live: "Thinking…" }))
    source.addEventListener("step_start", (event) => {
      const data = parse(event)
      change({ live: text(data.label) || "Working…" })
      if (typeof data.index === "number") {
        const tool = text(data.tool, 60)
        const prevSteps = getItems().find((entry) => entry.id === id)?.runSteps
        // A rejected/timed-out approval never gets a step_end — the next real step_start retires its "waiting" row.
        const settled = (prevSteps ?? []).map((s) =>
          s.state === "waiting" && s.index !== data.index ? { ...s, state: "failed" as const } : s,
        )
        patch(id, {
          runSteps: mergeRunStep(settled, {
            tool,
            label: text(data.label, 160),
            index: data.index,
            state: "active",
            at: Date.now(),
          }),
        })
      }
    })
    source.addEventListener("step_end", (event) => {
      const data = parse(event)
      const done = (getItems().find((entry) => entry.id === id)?.stepsDone ?? 0) + 1
      change({ stepsDone: done, live: data.ok === false ? `Step failed: ${text(data.error, 80) || text(data.label)}` : "" })
      // A connector step that failed for want of a sign-in becomes an inline "Connect" offer.
      const missing =
        data.ok === false && typeof data.error === "string"
          ? /"?([a-z0-9_]{2,40})"? is not connected/i.exec(data.error)?.[1]?.toLowerCase()
          : undefined
      if (typeof data.index === "number") {
        const prev = getItems().find((entry) => entry.id === id)?.runSteps?.find((s) => s.index === data.index)
        patch(id, {
          runSteps: mergeRunStep(getItems().find((entry) => entry.id === id)?.runSteps, {
            tool: text(data.tool, 60) || prev?.tool || "",
            label: text(data.label, 160) || prev?.label || "",
            index: data.index,
            state: data.ok === false ? "failed" : "done",
            ms: prev?.at ? Date.now() - prev.at : undefined,
          }),
        })
      }
      if (missing) patch(id, { connectApp: missing })
    })
    source.addEventListener("approval", (event) => {
      const data = parse(event)
      if (typeof data.approval_token !== "string") return
      const prev = getItems().find((entry) => entry.id === id)
      const nextIndex = (prev?.runSteps ?? []).reduce((m, s) => Math.max(m, s.index), -1) + 1
      patch(id, {
        runSteps: mergeRunStep(prev?.runSteps, {
          tool: text(data.tool, 60),
          label: text(data.label, 160),
          index: nextIndex,
          state: "waiting",
        }),
      })
      change({
        status: "awaiting_approval",
        live: "",
        approval: { approval_token: data.approval_token, label: text(data.label, 600), tool: text(data.tool, 60) },
        approvalPending: false,
      })
    })
    source.addEventListener("resumed", () => change({ status: "processing", approval: undefined, approvalPending: false }))
    source.addEventListener("done", () => {
      // The final text lives behind the status endpoint; ask for it right away instead of waiting for the next tick.
      closeStream(id)
      change({ live: "" })
      polledAt.set(id, 0)
      void poll()
    })
    source.onerror = () => {
      // The browser would retry on its own, but a stream that keeps failing should hand over to polling cleanly.
      closeStream(id)
      streamRetryAt.set(id, Date.now() + STREAM_RETRY_MS)
    }
  }

  // Search does not show a run's steps. When the run it started finishes, the answer arrives as ordinary text.
  const announceFinished = () => {
    let changed = false
    for (const item of getItems()) {
      if (item.from !== "chat" || item.told || !FINAL.has(item.status) || item.outputs === undefined) continue
      // An answer belongs to the conversation that asked. If another one is open, it waits until that one is reopened.
      if (item.chatId && item.chatId !== deps.getChatId()) continue
      item.told = true
      changed = true
      if (item.status === "unknown" || deps.getMessages().some((m) => m.answerFor === item.id)) continue
      const files = item.outputs.length ? `\n\nSaved to your Artifacts: ${item.outputs.map((o) => o.name).join(", ")}.` : ""
      const text =
        item.status === "completed"
          ? (item.note || "Done.") + files
          : item.status === "cancelled"
            ? "That was cancelled."
            : item.note || "That did not work out. Try asking again."
      const entry: ChatMsg = {
        role: "assistant",
        text,
        ts: Date.now(),
        answerFor: item.id,
        ...(item.connectApp ? { connect: { slug: item.connectApp, name: deps.appName(item.connectApp) } } : {}),
      }
      deps.setMessages([...deps.getMessages(), entry].slice(-MAX_CHAT_ITEMS))
      deps.saveChat()
      deps.syncChat()
    }
    if (changed) {
      save()
      refresh()
      scrollDown()
    }
  }

  const poll = async () => {
    if (polling || Date.now() < pausedUntil) return
    polling = true
    const now = Date.now()
    const due = getItems().filter(
      (item) =>
        (!FINAL.has(item.status) || item.outputs === undefined) &&
        now - (polledAt.get(item.id) ?? 0) >= (streams.has(item.id) ? STREAM_SAFETY_POLL_MS : pollDelay(item, now)),
    )
    try {
      await Promise.all(
        due.map(async (item) => {
          polledAt.set(item.id, now)
          if (!FINAL.has(item.status) && now - item.ts > GIVE_UP_MS) return patch(item.id, { status: "stalled" })
          try {
            const r = await api<{
              status?: string
              error?: string
              result?: string
              outputs?: RunOutput[]
              approval?: { approval_token?: string; label?: string; tool?: string }
            }>("/api/controller/agent/status/" + encodeURIComponent(item.id), { signal })
            if (r.status === 401) {
              pausedUntil = Date.now() + SESSION_RETRY_MS
              return say(reason(r, ""), true)
            }
            if (r.status === 404) return patch(item.id, { status: "unknown", note: "", outputs: [] })
            if (!r.ok || !r.data.status) return
            const note = r.data.error || r.data.result || ""
            const outputs = Array.isArray(r.data.outputs) ? r.data.outputs : []
            const outputsChanged = item.outputs === undefined || JSON.stringify(outputs) !== JSON.stringify(item.outputs)
            const approval =
              r.data.status === "awaiting_approval" && typeof r.data.approval?.approval_token === "string"
                ? {
                    approval_token: r.data.approval.approval_token,
                    label: r.data.approval.label,
                    tool: r.data.approval.tool,
                  }
                : undefined
            if (
              r.data.status !== item.status ||
              note !== item.note ||
              outputsChanged ||
              approval?.approval_token !== item.approval?.approval_token
            ) {
              patch(item.id, {
                status: r.data.status,
                note,
                outputs,
                approval,
                approvalPending: false,
                ...(FINAL.has(r.data.status) ? { live: "" } : {}),
              })
              if (FINAL.has(r.data.status)) {
                closeStream(item.id)
                // Task runs have no chat message to carry the suggestion, so surface it as a hint.
                // Chat runs get it inside the announced answer instead (announceFinished).
                if (item.connectApp && !item.connectNotified && item.from !== "chat" && !deps.isGuest()) {
                  const slug = item.connectApp
                  const name = deps.appName(slug)
                  patch(item.id, { connectNotified: true })
                  say(`"${name}" is not connected.`, false, {
                    label: `Connect ${name}`,
                    run: () => window.location.assign(`/settings/apps/connect?app=${encodeURIComponent(slug)}`),
                  })
                }
              }
            }
          } catch {}
        }),
      )
      // Debits land in real time during a run — refresh the Usage numbers while anything is live.
      if (!deps.isGuest() && getItems().some((item) => !FINAL.has(item.status)) && deps.creditsStale()) deps.loadCredits()
    } finally {
      polling = false
    }
    if (due.length && !signal.aborted) {
      if (deps.hasUnsavedItems()) save()
      refresh()
    }
    announceFinished()
  }

  return { approveOp, cancelOp, closeStream, watch, poll, streams, polledAt }
}
