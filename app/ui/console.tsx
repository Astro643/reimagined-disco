import { clientEntry, navigate, on, ref } from "remix/component"
import type { Handle } from "remix/component"

import { api, reason, store, installConsoleCacheGuards, CONSOLE_CACHE_RESET } from "./client.ts"
import { CONSOLE_CACHE_PATHS, consoleCache, consoleCacheScope } from "./console/cache.ts"
import { chatReply } from "../lib/replies.ts"
import { uploadLimitBytes } from "../lib/upload-limits.ts"
import { CONSOLE_PATH } from "./paths.ts"

import {
  CHAT_ID_KEY, CHAT_KEY, STORAGE_CHOICE_KEY, CHAT_OWNER_KEY, CONSENT_KEY, DEBIT_LABELS, FINAL, GIVE_UP_MS,
  GUEST_FREE, GUEST_IDEAS, IDEAS_ASK, IDEAS_DISCORD, IDEAS_TASK, LABELS, LEGACY_KEYS, MAX_ATTACH,
  MAX_CHAT_ITEMS, MAX_ITEMS, MODE_HINT_KEY, MODE_KEY, POLL_MS, SESSIONS_SHOWN,
  SLOW_API_MS, SLOW_POLL_MS, STORE_KEY,
  STREAM_RETRY_MS, STREAM_SAFETY_POLL_MS, SESSION_RETRY_MS, TOOLS_KEY, centsMoney, connectorBlurb,
  fmtSize, mergeRunStep, scheduleWhen, splitInterval, UNIT_MINUTES, DAY_LABELS, stamp,
  type Attachment, type ChatMsg, type ConnectorItem, type ConsoleViewer, type CreditInfo,
  type DiscordStatus, type Mode, type OpItem, type Popup, type PreviewData,
  type RunSession, type ScheduleItem, type View,
} from "./console/shared.ts"
import { startOnboarding } from "./console/onboarding.ts"
import { SKILLS } from "./console/skills.ts"
import { ICON, ic } from "./console/icons.tsx"
import { createRuns } from "./console/runs.ts"
import { createGuests } from "./console/guests.tsx"
import { createViews, type ConsoleViewCtx } from "./console/views.tsx"

import { activeScheduleAttempt, type WorkspaceSearchResult, type ScheduleAttempt } from "../lib/workspace-search.ts"
import type { AccountArtifact } from "../lib/artifacts.ts"

export type { ConsoleViewer } from "./console/shared.ts"

export const Console = clientEntry(import.meta.url, function Console(handle: Handle<{ viewer?: ConsoleViewer }>) {
  // Opened straight away on the home page: the server says who is there, so nothing waits on a round trip.
  const boot = handle.props.viewer
  let items: OpItem[] = []
  let loaded = false
  let hint = ""
  let hintIsError = false
  let chatDraft = ""
  let messages: ChatMsg[] = []
  let chatBusy = false
  let busy = false
  let input: HTMLTextAreaElement | undefined
  let codeInput: HTMLInputElement | undefined
  let listEl: HTMLElement | undefined
  let isOpen = Boolean(boot)
  let opening = false
  let panel: HTMLElement | undefined
  let returnTo: HTMLElement | null = null
  let discord: DiscordStatus = { connected: false, configured: true }
  let discordLoaded = false
  let discordFailed = false
  let schedules: ScheduleItem[] = []
  let automationsOpen = false
  const cancellingSchedules = new Set<string>()
  let runSessions: RunSession[] = []
  let sessionsState: "idle" | "loading" | "ready" | "error" = "idle"
  let selectedSessionId = ""
  // The saved session the open conversation belongs to ("" until its first message).
  let chatId = ""
  // True once the server has confirmed it holds this conversation.
  let chatSynced = false
  let chatSaves: Promise<unknown> = Promise.resolve()
  let lastRunId = ""
  let drawerOpen = false
  let drawerSearch = ""
  let view: View = "home"
  let mode: Mode = "search"
  // One-time nudge toward Code; cleared the first time the person switches to it.
  let computerHint = true
  let userId = boot?.id ?? ""
  let cacheScope = boot?.cacheScope ?? ""
  let renderedScope = ""
  let identityEpoch = 0
  let sessionsLoading = false
  let connectorsLoading = false
  let sessionsRequest = 0
  let connectorsRequest = 0
  // A visitor who is not signed in: Search only, a few free messages, nothing stored on the server but a counter.
  let isGuest = boot?.guest === true
  let guestLeft = boot?.guestLeft ?? GUEST_FREE
  let guestOver = (boot?.guestLeft ?? GUEST_FREE) <= 0
  let consent: "" | "accepted" | "rejected" = ""
  let sessionMenuId = ""
  let renamingId = ""
  let renameValue = ""
  let popup: Popup = ""
  // Artifact preview: created files open in a viewer (they are text, up to 1 MB) with a download button.
  const ART_PREVIEW_CAP = 200_000
  let artPreview: { name: string; href: string; text: string; loading: boolean; error?: string } | null = null
  let accountArtifacts: AccountArtifact[] = []
  let artifactsCursor: string | null = null
  let artifactsLoading = false
  let artifactsError = ""
  let artifactsRetryMore = false
  let artifactsRequest = 0
  let artifactsController: AbortController | undefined
  let artifactsTimer: ReturnType<typeof setTimeout> | undefined
  let previewController: AbortController | undefined
  let previewRequest = 0
  let sessionsOpen = false
  let sessionsExpanded = false
  let userName = boot?.name ?? ""
  let ideaSeed = 0

  let artLayout: "grid" | "list" = "grid"
  let artSearch = ""
  let workspaceQuery = ""
  let workspaceResults: WorkspaceSearchResult[] = []
  let workspaceCursor: string | null = null
  let workspaceSearchLoading = false
  let workspaceSearchError = ""
  let workspaceSearchRetryMore = false
  let workspaceSearchRequest = 0
  let workspaceSearchTimer: ReturnType<typeof setTimeout> | undefined
  let searchController: AbortController | undefined
  let automationComposer = false
  let schedulesLoading = false
  let schedulesRequest = 0
  let schedulesError = ""
  let schedulesAt = 0
  const runningSchedules = new Set<string>()
  const automationRequestIds = new Map<string,string>()
  const automationAcceptedIds = new Map<string,string>()
  const automationMessages = new Map<string,string>()
  const expandedAutomations = new Set<string>()
  // The automation being edited. Cadence is sent only if it changed, so a prompt fix keeps the next run time.
  type Draft = { id: string; prompt: string; kind: string; runAt: string; weekday: number; every: number; unit: keyof typeof UNIT_MINUTES; cadence: string; saving: boolean; error: string }
  let editing: Draft | null = null
  const togglingSchedules = new Set<string>()
  let artNewest = true
  let pluginTab: "plugins" | "skills" = "plugins"
  let pluginScope: "discover" | "installed" = "discover"
  let pluginCat: "all" | "common" | "more" = "all"
  let pluginSearch = ""
  // The signed-in user's plan, captured from the session check when the Console opens. The local
  // template tier needs it for plan-aware replies; until it is known the server path answers instead.
  let userPlan: string | null = boot && !boot.guest ? (boot.plan ?? null) : null
  let menuOpen = false
  let plusBtn: HTMLButtonElement | undefined

  let menuView: "main" | "connectors" | "skills" = "main"
  let connectors: { state: "idle" | "loading" | "ready" | "error"; enabled: boolean; canRequest: boolean; requestLeft?: number | null; items: ConnectorItem[] } = {
    state: "idle",
    enabled: true,
    canRequest: false,
    items: [],
  }
  let connectorRequestPending = ""
  let connectorRequestMessage = ""
  let connectorRequestIsError = false
  const requestedConnectors = new Set<string>()
  let attachments: Attachment[] = []
  let uploading = 0
  // AI-credit balances for the Usage pill; refetched while runs are live so the numbers tick down.
  let credits: CreditInfo | null = null
  let creditsAt = 0
  let fileInput: HTMLInputElement | undefined
  let codeDraft = ""
  let codeError = ""
  let linking = false
  const autosize = () => {
    if (!input?.isConnected) return
    input.style.height = "auto"
    input.style.height = Math.min(input.scrollHeight, 220) + "px"
  }
  // refresh() re-renders the whole Console tree, and streams/polls can fire it many times a
  // second. Coalesce to at most one render+layout pass per animation frame.
  let refreshQueued = false
  const refresh = () => {
    if (refreshQueued) return
    refreshQueued = true
    requestAnimationFrame(() => {
      refreshQueued = false
      handle.update()
      handle.queueTask(autosize)
    })
  }
  const draft = () => chatDraft
  // The task input and the code input replace each other, so a saved reference can be a removed node.
  const focusInput = () => {
    if (input?.isConnected) input.focus()
    else if (codeInput?.isConnected) codeInput.focus()
  }
  const say = (message = "", isError = false) => {
    hint = message
    hintIsError = isError
  }
  const setDraft = (value: string) => {
    chatDraft = value
    if (input?.isConnected) input.value = value
  }
  const save = () => {
    if (!isGuest && storageChoice() !== "all") return
    itemsDirty = false
    store.save(
      STORE_KEY,
      items.map(({ approval: _approval, approvalPending: _pending, live: _live, stepsDone: _done, ...item }) => item),
      MAX_ITEMS,
    )
  }
  // Signed in: nothing is kept on the device until "Accept all".
  let choiceOpen = false
  const storageChoice = () => {
    try {
      const [id, choice] = (localStorage.getItem(STORAGE_CHOICE_KEY) ?? "").split(":")
      return id === userId ? choice : ""
    } catch { return "" }
  }
  const chooseStorage = (choice: "all" | "min") => {
    try {
      localStorage.setItem(STORAGE_CHOICE_KEY, `${userId}:${choice}`)
      if (choice === "min") for (const key of [CHAT_KEY, STORE_KEY, CHAT_ID_KEY, CHAT_OWNER_KEY]) localStorage.removeItem(key)
    } catch {}
    if (choice === "min") consoleCache.clear()
    else { saveChat(); save() }
    choiceOpen = false
    refresh()
    setTimeout(focusInput, 30)
  }
  // Set by /welcome: run onboarding once the Console is on screen. The cookie card waits until it is over.
  let onboarding = false
  const maybeOnboard = () => {
    if (onboarding || isGuest || !document.cookie.split("; ").includes("ctl_tour=1")) return
    document.cookie = "ctl_tour=; Path=/; Max-Age=0"
    onboarding = true
    goView("home")
    refresh()
    setTimeout(() => startOnboarding(() => { onboarding = false; goView("home"); refresh() }, handle.signal), 400)
  }

  const storageCard = () => !onboarding && !isGuest && loaded && userId && (choiceOpen || !storageChoice()) ? (
    <section class="cx-guest-card cx-consent" aria-labelledby="cx-storage-h">
      <button class="cx-consent-x" type="button" aria-label="Close" title="Close" mix={on("click", () => { if (storageChoice()) { choiceOpen = false; refresh() } else chooseStorage("min") })}>×</button>
      <h2 id="cx-storage-h">Cookies and storage</h2>
      <p>
        A sign-in cookie is required. Accept all also saves chats and page data in this browser so pages open faster.{" "}
        <a href="/privacy#cookies" target="_blank" rel="noopener">Policy</a>
      </p>
      <div class="cx-guest-actions">
        <button class="cx-btn-dark" type="button" mix={on("click", () => chooseStorage("all"))}>Accept all</button>
        <button class="cx-btn-line" type="button" mix={on("click", () => chooseStorage("min"))}>Essential only</button>
      </div>
    </section>
  ) : null

  const saveChat = () => {
    if (!isGuest && storageChoice() !== "all") return
    // A guest who rejected cookies keeps nothing on this device.
    if (isGuest && consent !== "accepted") return
    store.save(CHAT_KEY, messages, MAX_CHAT_ITEMS)
    rememberChat()
  }
  const rememberChat = () => {
    try {
      localStorage.setItem(CHAT_ID_KEY, JSON.stringify({ id: chatId, synced: chatSynced }))
      if (userId) localStorage.setItem(CHAT_OWNER_KEY, userId)
    } catch {}
  }
  const ensureChatId = () => {
    if (!chatId && !isGuest) {
      chatId = "chat_" + crypto.randomUUID()
      chatSynced = false
    }
    return chatId
  }
  // Saves the conversation to the account. Local state updates immediately; the network post
  // is debounced so a burst of messages doesn't upload the whole history once per message.
  // Saves are queued so an older one can never land after a newer one.
  let syncTimer: ReturnType<typeof setTimeout> | undefined
  const syncChat = () => {
    if (isGuest || !messages.length) return
    consoleCache.invalidate()
    const id = ensureChatId()
    const snapshot = messages
    saveChat()
    chatCache.set(id, snapshot)
    const known = runSessions.find((session) => session.id === id)
    runSessions = [
      { id, prompt: snapshot[0]?.text.slice(0, 200) ?? "Conversation", title: known?.title, status: "completed", kind: "chat", ts: Date.now() },
      ...runSessions.filter((session) => session.id !== id),
    ]
    clearTimeout(syncTimer)
    syncTimer = setTimeout(() => {
      syncTimer = undefined
      chatSaves = chatSaves.then(async () => {
        try {
          const r = await api("/api/controller/chats/save", { method: "POST", body: { id, messages: snapshot }, signal: handle.signal })
          if (!r.ok) return say(reason(r, "This session could not be saved to your account."), true)
          if (chatId === id) {
            chatSynced = true
            rememberChat()
          }
        } catch {
          if (!handle.signal.aborted) say("This session could not be saved to your account.", true)
        }
      })
    }, 1200)
  }
  // Shows a saved conversation. A run that started in it but has no answer yet is picked up again.
  const showChat = (id: string, saved: ChatMsg[]) => {
    chatId = id
    chatSynced = true
    messages = saved
    let prompt = ""
    for (const m of saved) {
      if (m.role === "user") prompt = m.text
      const runId = m.runId
      if (!runId || saved.some((other) => other.answerFor === runId)) continue
      if (items.some((item) => item.id === runId)) patch(runId, { told: false, from: "chat", chatId: id })
      else items = [...items, { id: runId, prompt, ts: Date.now(), status: "processing", note: "", from: "chat" as const, chatId: id }].slice(-MAX_ITEMS)
    }
    saveChat()
    save()
  }
  const fetchChat = (id: string) => api<{ messages?: ChatMsg[] }>("/api/controller/chats?id=" + encodeURIComponent(id), { signal: handle.signal })
  // On opening the Console: drop another account's local chat, and pick up the latest saved copy of this one.
  const restoreChat = async () => {
    if (isGuest || !userId) return
    const identity = consoleCache.ticket()
    let owner = ""
    try {
      owner = localStorage.getItem(CHAT_OWNER_KEY) ?? ""
    } catch {}
    if (owner && owner !== userId) {
      chatId = ""
      chatSynced = false
      messages = []
      items = []
      save()
    }
    saveChat()
    if (!chatId) {
      if (messages.length) syncChat() // a chat from before sessions were saved
      return
    }
    const id = chatId
    try {
      await chatSaves
      const r = await fetchChat(id)
      if (!consoleCache.sameIdentity(identity) || chatId !== id || chatBusy || busy) return
      if (r.ok && r.data.messages && r.data.messages.length >= messages.length) showChat(id, r.data.messages)
      else if (r.status === 404 && chatSynced) {
        // Deleted elsewhere (or expired): do not bring it back from this device.
        chatId = ""
        chatSynced = false
        messages = []
        saveChat()
      }
    } catch {
      // Keep the copy on this device; the next reply saves it.
    }
    if (!handle.signal.aborted) {
      refresh()
      void poll()
    }
  }
  // Set by patch() so poll() only serializes items to localStorage when something changed.
  let itemsDirty = false
  const patch = (id: string, change: Partial<OpItem>) => {
    if (change.status && items.some((item) => item.id === id && item.status !== change.status)) consoleCache.invalidate()
    itemsDirty = true
    items = items.map((item) => (item.id === id ? { ...item, ...change } : item))
  }
  const networkError = () => {
    if (!handle.signal.aborted) say("Network error. Please try again.", true)
  }
  const scrollDown = () =>
    handle.queueTask(() => {
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
      listEl?.scrollTo({ top: listEl.scrollHeight, behavior })
    })
  const pushAssistant = (text: string, started = false, runId?: string) => {
    messages = [...messages, { role: "assistant" as const, text, started, ts: Date.now(), ...(runId ? { runId } : {}) }].slice(-MAX_CHAT_ITEMS)
    saveChat()
    syncChat()
  }

  // Keeps cached lists current with changes made elsewhere (other devices, scheduled runs).
  let pollTick = 0
  const pollLists = async () => {
    if (!isOpen || isGuest || !userId || document.visibilityState !== "visible") return
    void loadRunSessions(true)
    void loadSchedules()
    // Connectors and Discord call outside services, so they refresh less often.
    if (++pollTick % 4 === 0) { void loadConnectors(true); void loadDiscord() }
    if (view !== "artifacts" || artifactsLoading || artifactsError || artSearch.trim() || !artNewest || accountArtifacts.length > 30) return
    const request = artifactsRequest
    const r = await api<{ artifacts: AccountArtifact[]; nextCursor: string | null }>(CONSOLE_CACHE_PATHS[4]).catch(() => undefined)
    if (r?.ok && request === artifactsRequest) { accountArtifacts = r.data.artifacts; artifactsCursor = r.data.nextCursor; refresh() }
  }

  // Account settings live in the database; localStorage is only a first-paint copy.
  const savePrefs = (prefs: Record<string, string>) => {
    if (isGuest || !userId) return
    void fetch("/api/controller/preferences", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(prefs) }).catch(() => {})
  }
  const loadPrefs = async () => {
    if (isGuest || !userId) return
    const r = await api<{ prefs?: { mode?: Mode; side?: string; hint?: string } }>("/api/controller/preferences").catch(() => undefined)
    if (!r?.ok || !r.data.prefs) return
    const { mode: savedMode, side, hint } = r.data.prefs
    if (savedMode) mode = savedMode
    else savePrefs({ mode })
    if (hint) computerHint = false
    refresh()
  }

  const loadConnectors = async (force = false) => {
    if (connectorsLoading || (!force && connectors.state === "ready")) return
    connectorsLoading = true
    const request = ++connectorsRequest
    const stamp = consoleCache.ticket()
    if (!connectors.items.length) { connectors = { ...connectors, state: "loading" }; refresh() }
    try {
      const r = await api<{ enabled?: boolean; canRequest?: boolean; requestLeft?: number | null; items?: ConnectorItem[] }>("/api/controller/connectors", { signal: handle.signal })
      if (!consoleCache.current(stamp) || handle.signal.aborted) return
      connectors = r.ok
        ? { state: "ready", enabled: r.data.enabled !== false, canRequest: r.data.canRequest === true, requestLeft: r.data.requestLeft ?? null, items: r.data.items ?? [] }
        : { ...connectors, state: connectors.items.length ? "ready" : "error" }
    } catch {
      if (consoleCache.current(stamp)) connectors = { ...connectors, state: connectors.items.length ? "ready" : "error" }
    } finally {
      if (request !== connectorsRequest) return
      connectorsLoading = false
      if (!handle.signal.aborted) {
        refresh()
        if (stamp.scope && stamp.scope === consoleCache.ticket().scope && !consoleCache.current(stamp)) void loadConnectors(true)
      }
    }
  }
  const openConnectors = () => {
    menuView = "connectors"
    void loadConnectors()
    refresh()
  }
  const connectorRequestKey = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase()
  const requestConnector = async (value: string) => {
    const name = value.trim().replace(/\s+/g, " ")
    const key = connectorRequestKey(name)
    if (!connectors.canRequest || !name || connectorRequestPending || requestedConnectors.has(key)) return
    connectorRequestPending = key
    connectorRequestMessage = ""
    connectorRequestIsError = false
    refresh()
    try {
      const result = await api<{ redirect?: string; connected?: boolean; noAuth?: boolean; name?: string }>("/api/controller/connectors/request", {
        method: "POST",
        body: { name },
        signal: handle.signal,
      })
      if (!result.ok) {
        connectorRequestMessage = reason(result, "Could not send the connector request.")
        connectorRequestIsError = true
      } else if (result.data.redirect) {
        // The app exists in Composio's catalog: leave for the provider's own sign-in page.
        window.location.assign(result.data.redirect)
        return
      } else {
        requestedConnectors.add(key)
        connectorRequestMessage = result.data.connected
          ? `${result.data.name ?? name} is already connected.`
          : result.data.noAuth
            ? `${result.data.name ?? name} is ready to use — no sign-in needed.`
            : `Request sent for ${name}.`
        void loadConnectors()
      }
    } catch {
      connectorRequestMessage = "Network error. Please try again."
      connectorRequestIsError = true
    } finally {
      connectorRequestPending = ""
      refresh()
    }
  }

  const attachFiles = async (list: FileList | null) => {
    const picked = list ? [...list] : []
    if (fileInput) fileInput.value = ""
    if (!picked.length) return
    menuOpen = false
    const room = MAX_ATTACH - attachments.length - uploading
    if (room <= 0) {
      say(`You can attach up to ${MAX_ATTACH} files.`, true)
      return
    }
    const maxFileBytes = uploadLimitBytes(userPlan === "trial" ? "trial" : "free")
    for (const file of picked.slice(0, room)) {
      if (file.size > maxFileBytes) {
        say(`${file.name} is over ${fmtSize(maxFileBytes)}.`, true)
        continue
      }
      uploading++
      refresh()
      try {
        const form = new FormData()
        form.append("file", file)
        const r = await api<{ id?: string; name?: string; size?: number }>("/api/controller/uploads", {
          body: form,
          timeout: SLOW_API_MS,
          signal: handle.signal,
        })
        if (r.ok && r.data.id) attachments = [...attachments, { id: r.data.id, name: r.data.name || file.name, size: r.data.size ?? file.size }]
        else say(reason(r, `Could not attach ${file.name}.`), true)
      } catch {
        say(`Could not attach ${file.name}.`, true)
      }
      uploading--
    }
    refresh()
  }
  const removeAttachment = (id: string) => {
    attachments = attachments.filter((file) => file.id !== id)
    refresh()
    void api("/api/controller/uploads/delete", { method: "POST", body: { id }, signal: handle.signal }).catch(() => {})
  }

  const closeMenu = (restoreFocus = false) => {
    if (!menuOpen) return
    menuOpen = false
    menuView = "main"
    refresh()
    if (restoreFocus) plusBtn?.focus()
  }

  const loadDiscord = async () => {
    const stamp = consoleCache.ticket()
    try {
      const r = await api<DiscordStatus>("/api/controller/discord", { signal: handle.signal })
      if (!consoleCache.current(stamp) || handle.signal.aborted) return
      if (r.ok) {
        discord = { ...r.data, connected: Boolean(r.data.connected), configured: r.data.configured !== false }
        discordFailed = false
      } else discordFailed = true
    } catch { if (consoleCache.current(stamp)) discordFailed = !handle.signal.aborted }
    finally {
      if (!handle.signal.aborted) {
        if (consoleCache.current(stamp)) { discordLoaded = true; refresh() }
        else if (stamp.scope && stamp.scope === consoleCache.ticket().scope) void loadDiscord()
      }
    }
  }

  // When each list last answered (0 = never). A page shows what it holds and refetches only if older than FRESH_MS.
  const FRESH_MS = 10_000
  let artifactsAt = 0
  let searchAt = 0

  const loadSchedules = async () => {
    if (schedulesLoading) return
    schedulesLoading = true
    schedulesError = ""
    const request = ++schedulesRequest
    const stamp = consoleCache.ticket()
    refresh()
    try {
      const r = await api<{ schedules?: ScheduleItem[] }>("/api/controller/schedules", { signal: handle.signal })
      if (!consoleCache.current(stamp) || handle.signal.aborted) return
      if (r.ok && r.data.schedules) {
        schedules = r.data.schedules
        for (const schedule of schedules) {
          const accepted = automationAcceptedIds.get(schedule.id)
          if (accepted) { automationRequestIds.delete(schedule.id); automationAcceptedIds.delete(schedule.id) }
        }
      }
      else schedulesError = reason(r,"Could not load automations.")
    } catch {
      if (consoleCache.current(stamp) && !handle.signal.aborted) schedulesError = "Could not load automations."
    } finally {
      if (request !== schedulesRequest) return
      schedulesLoading = false
      schedulesAt = Date.now()
      if (!handle.signal.aborted) {
        refresh()
        if (stamp.scope && stamp.scope === consoleCache.ticket().scope && !consoleCache.current(stamp)) void loadSchedules()
      }
    }
  }

  const loadRunSessions = async (force = false) => {
    if (sessionsLoading || (!force && sessionsState === "ready")) return
    sessionsLoading = true
    const request = ++sessionsRequest
    const stamp = consoleCache.ticket()
    if (!runSessions.length) sessionsState = "loading"
    refresh()
    try {
      const r = await api<{ sessions?: RunSession[] }>("/api/controller/sessions", { signal: handle.signal })
      if (!consoleCache.current(stamp) || handle.signal.aborted) return
      if (!r.ok) sessionsState = runSessions.length ? "ready" : "error"
      else { runSessions = r.data.sessions ?? []; sessionsState = "ready" }
    } catch {
      if (consoleCache.current(stamp)) sessionsState = runSessions.length ? "ready" : "error"
    } finally {
      if (request !== sessionsRequest) return
      sessionsLoading = false
      if (!handle.signal.aborted) {
        refresh()
        if (stamp.scope && stamp.scope === consoleCache.ticket().scope && !consoleCache.current(stamp)) void loadRunSessions(true)
      }
    }
  }

  const loadCredits = async () => {
    if (isGuest) return
    const stamp = consoleCache.ticket()
    try {
      const r = await api<CreditInfo>("/api/controller/credits", { signal: handle.signal })
      if (consoleCache.current(stamp) && !handle.signal.aborted && r.ok && r.data) {
        credits = r.data
        creditsAt = Date.now()
        refresh()
      }
    } catch {
      // Balances are auxiliary; keep the last known numbers on a failed refresh.
    }
  }

  const closeArtifact = () => {
    previewRequest++
    previewController?.abort()
    artPreview = null
  }
  const resetArtifacts = () => {
    artifactsRequest++; artifactsController?.abort(); clearTimeout(artifactsTimer)
    accountArtifacts = []; artifactsCursor = null; artifactsError = ""; artifactsLoading = false
    artSearch = ""; closeArtifact()
  }
  const loadArtifacts = async (more = false) => {
    if (isGuest) return
    artifactsController?.abort()
    const controller = new AbortController()
    artifactsController = controller
    const request = ++artifactsRequest
    const identity = consoleCache.ticket()
    artifactsLoading = true; artifactsError = ""; artifactsRetryMore = more
    if (!more) {
      const cached = !artSearch.trim() && artNewest ? consoleCache.read<{ artifacts: AccountArtifact[]; nextCursor: string | null }>(CONSOLE_CACHE_PATHS[4]) : undefined
      if (cached && !accountArtifacts.length) { accountArtifacts = cached.artifacts; artifactsCursor = cached.nextCursor }
    }
    refresh()
    try {
      const params = new URLSearchParams({ q: artSearch.trim(), order: artNewest ? "newest" : "oldest" })
      if (more && artifactsCursor) params.set("cursor", artifactsCursor)
      const r = await api<{ artifacts: AccountArtifact[]; nextCursor: string | null }>("/api/controller/artifacts?" + params, { signal: controller.signal })
      if (request !== artifactsRequest || handle.signal.aborted || !consoleCache.sameIdentity(identity)) return
      if (!r.ok) artifactsError = reason(r, "Could not load your artifacts.")
      else { accountArtifacts = more ? [...accountArtifacts, ...r.data.artifacts] : r.data.artifacts; artifactsCursor = r.data.nextCursor }
    } catch {
      if (!controller.signal.aborted && request === artifactsRequest && consoleCache.sameIdentity(identity)) artifactsError = "Could not load your artifacts. Try again."
    } finally {
      if (request === artifactsRequest && !handle.signal.aborted) { artifactsLoading = false; artifactsAt = Date.now(); refresh() }
    }
  }
  const updateArtifactQuery = (value: string) => {
    artSearch = value.slice(0, 200)
    artifactsAt = 0
    artifactsRequest++; artifactsController?.abort(); clearTimeout(artifactsTimer)
    accountArtifacts = []; artifactsCursor = null; artifactsError = ""; artifactsLoading = true
    artifactsTimer = setTimeout(() => void loadArtifacts(), 250)
    refresh()
  }

  // Static rows that hold the space while a first load is in flight.
  const placeholder = (label: string) => (
    <div class="cx-ph" role="status"><span class="sr-only">{label}</span><i /><i /><i /></div>
  )

  const searchWorkspace = async (more = false) => {
    searchController?.abort()
    const controller = new AbortController()
    searchController = controller
    const request = ++workspaceSearchRequest
    const identity = consoleCache.ticket()
    workspaceSearchLoading = true
    workspaceSearchRetryMore = more
    workspaceSearchError = ""
    refresh()
    try {
      const params = new URLSearchParams({ q: workspaceQuery.trim() })
      if (more && workspaceCursor) params.set("cursor", workspaceCursor)
      const r = await api<{ results?: WorkspaceSearchResult[]; nextCursor?: string | null }>("/api/controller/workspace/search?" + params, { signal: controller.signal })
      if (request !== workspaceSearchRequest || handle.signal.aborted || !consoleCache.sameIdentity(identity)) return
      if (!r.ok) workspaceSearchError = reason(r,"Could not search your workspace.")
      else { workspaceResults = more ? [...workspaceResults, ...(r.data.results ?? [])] : r.data.results ?? []; workspaceCursor = r.data.nextCursor ?? null }
    } catch {
      if (!controller.signal.aborted && request === workspaceSearchRequest) workspaceSearchError = "Could not search your workspace. Try again."
    } finally {
      if (request === workspaceSearchRequest) { workspaceSearchLoading = false; searchAt = Date.now(); refresh() }
    }
  }
  const updateWorkspaceQuery = (value: string) => {
    workspaceQuery = value.slice(0,200)
    searchAt = 0
    workspaceSearchRequest++
    searchController?.abort()
    clearTimeout(workspaceSearchTimer)
    workspaceResults = []; workspaceCursor = null; workspaceSearchError = ""; workspaceSearchLoading = true
    workspaceSearchTimer = setTimeout(() => void searchWorkspace(),250)
    refresh()
  }

  const runAutomation = async (schedule: ScheduleItem) => {
    if (runningSchedules.has(schedule.id)) return
    const identity = consoleCache.ticket()
    runningSchedules.add(schedule.id)
    automationMessages.delete(schedule.id)
    const requestId = automationRequestIds.get(schedule.id) ?? crypto.randomUUID()
    automationRequestIds.set(schedule.id,requestId)
    refresh()
    try {
      const r = await api<{ attemptId?: string }>("/api/controller/schedules/run", { method: "POST", body: { id: schedule.id, requestId }, signal: handle.signal })
      if (!consoleCache.sameIdentity(identity) || handle.signal.aborted) return
      if (!r.ok) automationMessages.set(schedule.id,reason(r,"Could not start this automation."))
      else {
        if (r.data.attemptId) automationAcceptedIds.set(schedule.id,r.data.attemptId)
        automationMessages.set(schedule.id,"Queued. The next scheduled run is unchanged.")
        await loadSchedules()
      }
    } catch { if (consoleCache.sameIdentity(identity)) automationMessages.set(schedule.id,"The request may have reached the server. Retry to check the same request, or check Sessions.") }
    finally { if (consoleCache.sameIdentity(identity)) { runningSchedules.delete(schedule.id); if (!handle.signal.aborted) refresh() } }
  }

  const openDrawer = () => {
    if (!drawerOpen) {
      drawerOpen = true
      refresh()
    }
    void loadConnectors()
    void loadSchedules()
    void loadRunSessions()
  }

  const closeDrawer = () => {
    if (!drawerOpen) return
    drawerOpen = false
    refresh()
  }

  const deleteSchedule = async (id: string) => {
    if (cancellingSchedules.has(id) || !window.confirm("Delete this automation? Existing run results will stay in Sessions.")) return
    const identity = consoleCache.ticket()
    cancellingSchedules.add(id)
    try {
      const r = await api("/api/controller/schedules/delete", { method: "POST", body: { id }, signal: handle.signal })
      if (!consoleCache.sameIdentity(identity) || handle.signal.aborted) return
      if (r.ok) schedules = schedules.filter((s) => s.id !== id)
      else automationMessages.set(id,reason(r,"Could not delete this automation."))
    } catch {
      if (consoleCache.sameIdentity(identity)) networkError()
    } finally {
      if (consoleCache.sameIdentity(identity)) { cancellingSchedules.delete(id); refresh() }
    }
  }

  // Everything that happens once the Console is showing and the visitor is known.
  const begin = async () => {
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.documentElement.style.overflow = "hidden"
    if (renderedScope !== cacheScope || isGuest) {
      runSessions = []; schedules = []; sessionsState = "idle"
      schedulesRequest++; schedulesLoading = false; schedulesError = ""
      workspaceSearchRequest++; searchController?.abort(); clearTimeout(workspaceSearchTimer)
      workspaceResults = []; workspaceCursor = null; workspaceSearchError = ""; workspaceSearchLoading = false; searchAt = 0; artifactsAt = 0; schedulesAt = 0
      automationRequestIds.clear(); automationAcceptedIds.clear(); automationMessages.clear(); expandedAutomations.clear(); togglingSchedules.clear(); editing = null; runningSchedules.clear()
      resetArtifacts()
      sessionsRequest++; connectorsRequest++
      sessionsLoading = false; connectorsLoading = false
      discord = { connected: false, configured: true }; discordLoaded = false; discordFailed = false
      connectors = { state: "idle", enabled: true, canRequest: false, items: [] }
      credits = null; creditsAt = 0; chatCache.clear()
      renderedScope = cacheScope
    }
    if (isGuest) {
      userPlan = null
      userId = ""
      userName = ""
      cacheScope = ""
      consoleCache.clear()
      let owner = ""
      try { owner = localStorage.getItem(CHAT_OWNER_KEY) ?? "" } catch {}
      if (owner) { messages = []; items = []; chatId = ""; chatSynced = false }
      view = "home"
      refresh()
      scrollDown()
      setTimeout(focusInput, 30)
      return
    }
    // Only server-authenticated account/session scopes can unlock private snapshots.
    consoleCache.select(cacheScope)
    const cacheIdentity = consoleCache.ticket()
    await consoleCache.ready()
    if (!consoleCache.sameIdentity(cacheIdentity) || handle.signal.aborted) return
    const cachedSessions = consoleCache.read<{ sessions: RunSession[] }>("/api/controller/sessions")
    const cachedSchedules = consoleCache.read<{ schedules: ScheduleItem[] }>("/api/controller/schedules")
    const cachedConnectors = consoleCache.read<{ enabled: boolean; canRequest?: boolean; items: ConnectorItem[] }>("/api/controller/connectors")
    const cachedDiscord = consoleCache.read<DiscordStatus>("/api/controller/discord")
    if (cachedSessions) { runSessions = cachedSessions.sessions; sessionsState = "ready" }
    if (cachedSchedules) schedules = cachedSchedules.schedules
    if (cachedConnectors) connectors = { ...cachedConnectors, canRequest: cachedConnectors.canRequest === true, state: "ready" }
    if (cachedDiscord) { discord = cachedDiscord; discordLoaded = true }
    let localOwner = ""
    try { localOwner = localStorage.getItem(CHAT_OWNER_KEY) ?? "" } catch {}
    if (localOwner !== userId) {
      messages = []; items = []; chatId = ""; chatSynced = false
      saveChat(); save()
    }
    refresh()
    scrollDown()
    loadDiscord()
    loadSchedules()
    // Fetched up front so these pages are ready before they are opened.
    void loadArtifacts()
    void searchWorkspace()
    maybeOnboard()
    void loadRunSessions(true)
    void restoreChat()
    void loadConnectors(true)
    void loadCredits()
    void loadPrefs()
    setTimeout(focusInput, 30)
  }

  // The Console is an overlay on whatever page the person is on. It stays mounted while closed,
  // so requests keep being tracked and the latest status is there when it opens again.
  const open = async () => {
    if (isOpen || opening) return
    opening = true
    const attempt = ++identityEpoch
    const current = () => attempt === identityEpoch && !handle.signal.aborted
    try {
      const response = await fetch("/api/auth/get-session", { credentials: "same-origin", cache: "no-store", signal: handle.signal })
      if (!response.ok) return
      const data = await response.json()
      if (!current()) return
      if (data === null) { isGuest = true; cacheScope = "" }
      else {
        const account = (data as { user?: { id?: unknown; name?: unknown; email?: unknown; plan?: unknown } }).user
        const nextScope = consoleCacheScope(account?.id, (data as { session?: { id?: unknown } }).session?.id)
        if (!nextScope || typeof account?.id !== "string") return
        const verification = await fetch("/api/controller/verification-status", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }, signal: handle.signal })
        if (!current() || !verification.ok) return
        const status = await verification.json() as { verified?: unknown; cacheScope?: unknown }
        if (!current()) return
        if (status.cacheScope !== nextScope) { consoleCache.clear(); return }
        if (status.verified !== true) {
          consoleCache.clear()
          void navigate("/verify").catch(() => window.location.assign("/verify"))
          return
        }
        isGuest = false
        userId = account.id
        cacheScope = nextScope
        userPlan = typeof account.plan === "string" ? account.plan : null
        userName = typeof account.name === "string" && account.name.trim() ? account.name.trim() : typeof account.email === "string" ? account.email.split("@")[0] : ""
      }
      if (!current()) return
      isOpen = true
      begin()
    } catch {
      // A failed identity check never unlocks private cached data.
    } finally { if (current()) opening = false }
  }

  const close = () => {
    if (!isOpen) return
    isOpen = false
    menuOpen = false
    popup = ""
    sessionsOpen = false
    document.documentElement.style.overflow = ""
    refresh()
    if (returnTo?.isConnected) returnTo.focus()
    returnTo = null
  }

  const startNewSession = () => {
    if (busy || chatBusy || uploading) return
    selectedSessionId = ""
    drawerOpen = false
    view = "home"
    // A new session is a fresh conversation.
    messages = []
    chatId = ""
    chatSynced = false
    saveChat()
    setDraft("")
    say("")
    if (!isOpen) open()
    else {
      refresh()
      setTimeout(focusInput, 30)
    }
  }

  const createAutomation = () => {
    if (busy || chatBusy || uploading) return
    selectedSessionId = ""
    sessionsOpen = false
    if (!isOpen) open()
    goView("automations")
    automationComposer = true
    setDraft("every day at 9am: ")
    say('Start with “every day at 9am:” or “every Monday at 9am:”, then say what the task should do.')
    refresh()
    setTimeout(focusInput, 30)
  }

  // Starts a goal's run. There is no review step and no approval: the plan is drafted and the run begins at once.
  // Returns null on success, otherwise the text to show the person (an error or a question).
  const executePlan = async (data: PreviewData, prompt: string, origin: "task" | "chat" | "computer"): Promise<string | null> => {
    try {
      const r = await api<{ command_id?: string; status?: string }>("/api/controller/agent/execute", {
        body: { agent_plan: data.agent_plan },
        timeout: SLOW_API_MS,
        signal: handle.signal,
      })
      const id = r.data.command_id
      if (!r.ok || !id) return reason(r, "Could not start that request.")
      const ts = Date.now()
      items = [...items, { id, prompt, ts, status: r.data.status || "processing", note: "", from: origin === "task" ? undefined : ("chat" as const), chatId: origin === "task" ? undefined : chatId }].slice(-MAX_ITEMS)
      lastRunId = id
      if (origin === "task") selectedSessionId = id
      // A run started from a conversation is listed as that conversation, not on its own.
      if (origin === "task" || isGuest) runSessions = [
        { id, prompt, status: r.data.status || "processing", kind: "agent", ts },
        ...runSessions.filter((session) => session.id !== id),
      ].slice(0, MAX_ITEMS)
      sessionsState = "ready"
      save()
      attachments = [] // the run now owns them
      const started = items.find((entry) => entry.id === id)
      if (started) watch(started)
      if (origin === "task") setDraft("")
      return null
    } catch {
      networkError()
      return "Network error. Please try again."
    }
  }

  // origin "computer" is the conversational compute mode: the run is marked from:"chat" so its
  // answer lands back in the thread, but the plan keeps the shell and drops browser/research/helpers.
  const startGoal = async (prompt: string, origin: "task" | "chat" | "computer"): Promise<string | null> => {
    busy = true
    if (origin === "task") say("Starting…")
    refresh()
    let problem: string | null = null
    let plan: PreviewData | undefined
    try {
      const r = await api<PreviewData>("/api/controller/agent/preview", {
        body: {
          prompt,
          ...(equipped && origin !== "task" ? { skill: equipped } : {}),
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          off: origin === "computer" ? ["browser", "research", "subagents"] : [],
          files: attachments.map((file) => file.id),
          // Search works in a limited sandbox: artifact files only, no shell commands.
          ...(origin === "chat" ? { scope: "search" } : {}),
        },
        timeout: SLOW_API_MS,
        signal: handle.signal,
      })
      if (!r.ok) {
        problem = reason(r, "Could not start that.")
      } else if (r.data.scheduled) {
        automationComposer = false
        const when = scheduleWhen(r.data.scheduled)
        if (origin !== "task") pushAssistant(`Scheduled — ${when}: "${r.data.scheduled.prompt}". You can cancel it under Automations.`)
        else say(`Scheduled — ${when}.`)
        setDraft("")
        void loadSchedules()
      } else if (r.data.incomplete || !r.data.complete || !r.data.agent_plan) {
        problem = r.data.question || "I need a bit more detail before I can start that."
      } else {
        plan = r.data
      }
    } catch {
      problem = "Network error. Please try again."
    }
    if (plan && !problem) problem = await executePlan(plan, prompt, origin)
    busy = false
    if (!handle.signal.aborted) {
      const estimate = plan?.estimate_cents ? ` — about ${centsMoney(plan.estimate_cents)} of AI credits` : ""
      // Code answers in the thread, so only Automations (has no thread) reports under the box; chat and
      // Code runs get the estimate as a thread note instead.
      if (origin === "task" && (problem || plan)) say(problem ?? `Started${estimate}.`, Boolean(problem))
      else if (!problem && plan?.estimate_cents && origin !== "task") pushAssistant(`Started — about ${centsMoney(plan.estimate_cents)} of AI credits.`)
      refresh()
      if (origin === "task" && problem) focusInput()
    }
    return problem
  }

  // The equipped skill: sent by name with each message until removed.
  let equipped = ""

  const sendChat = async (text: string) => {
    const history = messages.slice(-8).map(({ role, text: t }) => ({ role, text: t }))
    messages = [...messages, { role: "user" as const, text, ts: Date.now() }].slice(-MAX_CHAT_ITEMS)
    selectedSessionId = ""
    saveChat()
    setDraft("")
    say("")
    chatBusy = true
    refresh()
    scrollDown()
    // A message that never got an answer goes back into the box, so it can be sent again without retyping.
    const unsend = () => {
      messages = messages.slice(0, -1)
      saveChat()
      chatDraft = text
      if (input?.isConnected) input.value = text
    }
    try {
      // Tier 1: the deterministic template layer, same one the server runs first — instant and free.
      // It needs the live Discord/plan context, so it only answers once both are known.
      if (!equipped && discordLoaded && userPlan !== null) {
        const canned = chatReply(text, {
          discord: discord.connected ? `connected (${discord.guild?.name ?? "Discord server"})` : "not connected",
          plan: userPlan === "trial" ? "Trial" : userPlan === "free" ? "Free" : "none",
        })
        if (canned) {
          pushAssistant(canned)
          return
        }
      }
      const r = await api<{ reply?: string; task?: string | null; code?: string; guest?: { remaining?: number } }>("/api/controller/chat", {
        body: {
          message: text,
          history,
          ...(equipped ? { skill: equipped } : {}),
          ...(isGuest ? { consent: consent === "accepted" ? "accepted" : "rejected" } : {}),
        },
        timeout: SLOW_API_MS,
        signal: handle.signal,
      })
      if (isGuest && r.status === 429 && r.data.code === "GUEST_LIMIT") {
        guestOver = true
        guestLeft = 0
        unsend()
      } else if (!r.ok || !r.data.reply) {
        say(reason(r, "Could not get a reply."), true)
        unsend()
      } else if (r.data.task && !isGuest) {
        // The conversation acts on what it is asked: the run starts right away and shows up under the reply.
        ensureChatId()
        lastRunId = ""
        const problem = await startGoal(r.data.task, "chat")
        pushAssistant(problem ?? r.data.reply, !problem, lastRunId)
      } else {
        pushAssistant(r.data.reply)
        if (isGuest && typeof r.data.guest?.remaining === "number") {
          guestLeft = r.data.guest.remaining
          guestOver = guestLeft <= 0
        }
      }
    } catch {
      networkError()
      if (!handle.signal.aborted) unsend()
    } finally {
      chatBusy = false
      if (!handle.signal.aborted) {
        refresh()
        scrollDown()
        focusInput()
      }
    }
  }

  // Code mode: the message goes straight into a compute run (no chat-model preamble — the run's
  // own answer arrives in the thread when it finishes, same as Search-spawned runs).
  const sendComputer = async (text: string) => {
    messages = [...messages, { role: "user" as const, text, ts: Date.now() }].slice(-MAX_CHAT_ITEMS)
    selectedSessionId = ""
    saveChat()
    setDraft("")
    say("")
    chatBusy = true
    refresh()
    scrollDown()
    ensureChatId()
    lastRunId = ""
    const problem = await startGoal(text, "computer")
    pushAssistant(problem ?? "On it — I'll work on that in your computer and report back.", !problem, lastRunId)
    chatBusy = false
    if (!handle.signal.aborted) {
      refresh()
      scrollDown()
      focusInput()
    }
  }

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    const text = draft().trim()
    if (!text || chatBusy || busy) return
    // Automations writes schedules and tasks directly; on the main screen Code runs sandboxed
    // compute tasks conversationally and Search is a conversation.
    if (view === "automations") void startGoal(text, "task")
    else if (view === "home" && mode === "computer") void sendComputer(text)
    else void sendChat(text)
  }

  const linkServer = async () => {
    if (linking) return
    const code = codeDraft.replace(/[^A-Za-z]/g, "").toUpperCase()
    if (code.length !== 6) {
      codeError = "Enter the 6-letter code from /link, like DGF-GFJ."
      refresh()
      return
    }
    linking = true
    codeError = ""
    refresh()
    try {
      const r = await api<{ connected?: boolean; guild?: { id: string; name: string } }>("/api/controller/discord/link", {
        body: { code },
        signal: handle.signal,
      })
      if (!r.ok) {
        codeError = reason(r, "Could not link that code.")
      } else {
        discord = { ...discord, connected: true, guild: r.data.guild ?? null }
        codeDraft = ""
        say("")
      }
    } catch {
      codeError = "Network error. Please try again."
    } finally {
      linking = false
      if (!handle.signal.aborted) {
        refresh()
        if (discord.connected) setTimeout(focusInput, 30)
      }
    }
  }

  const unlinkServer = async () => {
    if (!window.confirm("Disconnect this server? Your runs will lose access to it until you link it again.")) return
    try {
      const r = await api("/api/controller/discord/unlink", { method: "POST", body: {}, signal: handle.signal })
      if (!r.ok) {
        say(reason(r, "Could not disconnect."), true)
      } else {
        discord = { ...discord, connected: false, guild: null }
        say("")
      }
    } catch {
      networkError()
    }
    refresh()
  }

  // An untitled session is named after the first words of its prompt.
  const sessionName = (session: RunSession) => {
    if (session.title) return session.title
    const line = session.prompt.trim().split("\n")[0].replace(/\s+/g, " ")
    return line.length <= 32 ? line : line.slice(0, 32).replace(/\s+\S*$/, "") + "…"
  }

  const startRename = (session: RunSession) => {
    sessionMenuId = ""
    renamingId = session.id
    renameValue = sessionName(session)
    refresh()
  }

  const commitRename = async (session: RunSession) => {
    if (renamingId !== session.id) return
    renamingId = ""
    const title = renameValue.trim().slice(0, 120)
    if (title === sessionName(session) || (!title && !session.title)) {
      refresh()
      return
    }
    const before = runSessions
    runSessions = runSessions.map((entry) => (entry.id === session.id ? { ...entry, title: title || undefined } : entry))
    refresh()
    try {
      const r = await api("/api/controller/sessions/rename", { method: "POST", body: { id: session.id, title }, signal: handle.signal })
      if (!r.ok) {
        runSessions = before
        say(reason(r, "Could not rename that session."), true)
      }
    } catch {
      runSessions = before
      networkError()
    } finally {
      if (!handle.signal.aborted) refresh()
    }
  }

  const deleteSession = async (session: RunSession) => {
    sessionMenuId = ""
    refresh()
    const label = sessionName(session)
    if (!window.confirm(`Delete "${label.length > 60 ? label.slice(0, 57) + "…" : label}"? Its steps and files are removed for good.`)) return
    try {
      const r = await api("/api/controller/sessions/delete", { method: "POST", body: { id: session.id }, signal: handle.signal })
      if (!r.ok) {
        say(reason(r, "Could not delete that session."), true)
      } else {
        runSessions = runSessions.filter((entry) => entry.id !== session.id)
        items = items.filter((entry) => entry.id !== session.id)
        if (selectedSessionId === session.id) selectedSessionId = ""
        if (chatId === session.id) {
          chatId = ""
          chatSynced = false
          messages = []
          saveChat()
        }
        closeStream(session.id)
        save()
        say("")
      }
    } catch {
      networkError()
    } finally {
      if (!handle.signal.aborted) refresh()
    }
  }

  // Run watching: live streams, status polling, approvals and cancel — the "runs" feature,
  // extracted to console/runs.ts. State stays here; the module gets read/write accessors.
  const runs = createRuns({
    signal: handle.signal,
    getItems: () => items,
    patch,
    save,
    refresh,
    say,
    networkError,
    scrollDown,
    isGuest: () => isGuest,
    loadCredits: () => void loadCredits(),
    creditsStale: () => Date.now() - creditsAt > 8000,
    getChatId: () => chatId,
    getMessages: () => messages,
    setMessages: (next) => {
      messages = next
    },
    saveChat,
    syncChat,
    hasUnsavedItems: () => itemsDirty,
  })
  const { closeStream, watch, poll, streams, polledAt } = runs

  // Guest cards — small feature module; state stays here via accessors.
  const guests = createGuests({
    getConsent: () => consent,
    setConsent: (value) => {
      consent = value
    },
    isGuest: () => isGuest,
    guestOver: () => guestOver,
    guestLeft: () => guestLeft,
    loaded: () => loaded,
    clearMessages: () => {
      messages = []
    },
    refresh,
    focusInput,
  })
  const { chooseConsent, consentCard, limitCard, guestBlock, guestConsent, guestNote } = guests

  // View layer, part 1 — run rows, empty states, chat thread, Discord connect panel.
  // State stays here; the views read and write it through this context.
  const viewCtx: ConsoleViewCtx = {
    setDraft,
    refresh,
    focusInput,
    messages: () => messages,
    chatBusy: () => chatBusy,
    discord: () => discord,
    setCodeDraft: (value: string) => {
      codeDraft = value
    },
    codeError: () => codeError,
    setCodeError: (value: string) => {
      codeError = value
    },
    linking: () => linking,
    setCodeInput: (el: HTMLInputElement | undefined) => {
      codeInput = el
    },
    linkServer,
    discordLoaded: () => discordLoaded,
    discordFailed: () => discordFailed,
    setDiscordFailed: (value: boolean) => {
      discordFailed = value
    },
    setDiscordLoaded: (value: boolean) => {
      discordLoaded = value
    },
    loadDiscord,
    unlinkServer,
  }
  const { chatView, taskView } = createViews(viewCtx)

  const scrollToSession = (id: string, attempt = 0) => {
    const row = document.getElementById("run-session-" + id)
    if (row) {
      row.scrollIntoView({ block: "nearest" })
      return
    }
    if (attempt < 20 && !handle.signal.aborted) setTimeout(() => scrollToSession(id, attempt + 1), 50)
  }

  const chatCache = new Map<string, NonNullable<Awaited<ReturnType<typeof fetchChat>>["data"]["messages"]>>()
  const openChatSession = async (session: RunSession) => {
    if (busy || chatBusy) return
    const identity = consoleCache.ticket()
    const show = (saved: NonNullable<Awaited<ReturnType<typeof fetchChat>>["data"]["messages"]>) => {
      selectedSessionId = ""
      drawerOpen = false
      sessionsOpen = false
      view = "home"
      say("")
      showChat(session.id, saved)
      if (!isOpen) open()
    }
    const cached = chatCache.get(session.id)
    if (cached) {
      show(cached)
      refresh()
      scrollDown()
    }
    chatBusy = true
    refresh()
    try {
      await chatSaves
      const r = await fetchChat(session.id)
      if (!consoleCache.sameIdentity(identity)) return
      if (!r.ok || !r.data.messages) {
        say(reason(r, "Could not open that session."), true)
      } else {
        chatCache.set(session.id, r.data.messages)
        show(r.data.messages)
      }
    } catch {
      networkError()
    }
    chatBusy = false
    if (!handle.signal.aborted) {
      refresh()
      scrollDown()
      void poll()
    }
  }

  const prefetchChat = async (session: RunSession) => {
    if (session.kind !== "chat" || chatCache.has(session.id)) return
    try {
      const r = await fetchChat(session.id)
      if (r.ok && r.data.messages && !chatCache.has(session.id)) chatCache.set(session.id, r.data.messages)
    } catch {}
  }

  const openRunSession = (session: RunSession) => {
    if (session.kind === "chat") return void openChatSession(session)
    if (busy) return
    const existing = items.find((item) => item.id === session.id)
    const item = existing
      ? { ...existing, prompt: session.prompt, ts: session.ts, status: session.status }
      : {
          id: session.id,
          prompt: session.prompt,
          ts: session.ts,
          status: session.status,
          note: "",
        }
    items = [...items.filter((entry) => entry.id !== session.id), item].sort((a, b) => a.ts - b.ts).slice(-MAX_ITEMS)
    selectedSessionId = session.id
    drawerOpen = false
    view = "home"
    save()
    refresh()
    if (!isOpen) open()
    setTimeout(() => scrollToSession(session.id), 40)
    watch(item)
    void poll()
  }

  handle.queueTask(() => {
    installConsoleCacheGuards()
    window.addEventListener(CONSOLE_CACHE_RESET, () => {
      identityEpoch++; opening = false; renderedScope = ""
      schedulesRequest++; schedulesLoading = false; schedulesError = ""
      workspaceSearchRequest++; searchController?.abort(); clearTimeout(workspaceSearchTimer)
      workspaceResults = []; workspaceCursor = null; workspaceQuery = ""; workspaceSearchLoading = false; workspaceSearchError = ""
      automationRequestIds.clear(); automationAcceptedIds.clear(); automationMessages.clear(); expandedAutomations.clear(); togglingSchedules.clear(); editing = null; runningSchedules.clear()
      resetArtifacts()
      close()
      userId = ""; cacheScope = ""; userPlan = null; userName = ""
      items = []; messages = []; chatId = ""; chatSynced = false
      runSessions = []; schedules = []; sessionsState = "idle"
      discord = { connected: false, configured: true }; discordLoaded = false
      connectors = { state: "idle", enabled: true, canRequest: false, items: [] }
      credits = null; creditsAt = 0; chatCache.clear()
      for (const id of [...streams.keys()]) closeStream(id)
      try { for (const key of [STORE_KEY, CHAT_KEY, CHAT_ID_KEY, CHAT_OWNER_KEY]) localStorage.removeItem(key) } catch {}
      refresh()
    }, { signal: handle.signal })
    window.addEventListener("pageshow", (event) => {
      if (event.persisted && location.pathname === "/") open()
    }, { signal: handle.signal })
    items = store.load<OpItem>(STORE_KEY).filter((item) => item && typeof item.id === "string" && typeof item.prompt === "string")
    const loadLog = (key: string) =>
      store
        .load<ChatMsg>(key)
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
        .map((m) => ({ ...m, ts: typeof m.ts === "number" ? m.ts : undefined }))
    messages = loadLog(CHAT_KEY)
    try {
      const saved = JSON.parse(localStorage.getItem(CHAT_ID_KEY) ?? "null") as { id?: unknown; synced?: unknown } | null
      chatId = typeof saved?.id === "string" ? saved.id : ""
      chatSynced = saved?.synced === true
    } catch {}
    try {
      const saved = localStorage.getItem(CONSENT_KEY)
      consent = saved === "accepted" || saved === "rejected" ? saved : ""
    } catch {}
    try {
      const savedMode = localStorage.getItem(MODE_KEY)
      if (savedMode === "computer" || savedMode === "search") mode = savedMode
      computerHint = localStorage.getItem(MODE_HINT_KEY) !== "1"
      // Capability toggles no longer exist; drop any choice saved by an earlier version so nothing stays switched off unseen.
      localStorage.removeItem(TOOLS_KEY)
      // Teammates are gone; drop their saved conversation, name and icon picks.
      for (const key of LEGACY_KEYS) localStorage.removeItem(key)
    } catch {}
    loaded = true
    const pollTimer = setInterval(() => void pollLists(), 30_000)
    handle.signal.addEventListener("abort", () => clearInterval(pollTimer), { once: true })
    refresh()

    // Everything opens in the Console: the home page shows it straight away.
    if (boot) begin()
    else if (location.pathname === "/") open()

    const tick = setInterval(() => {
      if (document.hidden) return
      if (isOpen && !isGuest && view === "automations" && Date.now() - schedulesAt > 10_000) void loadSchedules()
      for (const item of items) watch(item)
      poll()
    }, POLL_MS)
    handle.signal.addEventListener("abort", () => {
      clearInterval(tick)
      searchController?.abort(); clearTimeout(workspaceSearchTimer)
      resetArtifacts()
      for (const id of [...streams.keys()]) closeStream(id)
      document.documentElement.style.overflow = ""
    })

    // Every "Open Console" link opens the overlay. Capture phase, so it wins over any link handling.
    document.addEventListener(
      "click",
      (event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        if (!(event.target instanceof Element) || !event.target.closest("[data-open-console]")) return
        event.preventDefault()
        event.stopImmediatePropagation()
        open()
      },
      { capture: true, signal: handle.signal },
    )

    // A real navigation leaves the Console behind — the overlay belongs to the page it was opened on.
    // Links that keep it (data-open-console, ⌘K) never navigate, so they never reach this.
    window.addEventListener(
      "rmx:navigation",
      () => {
        identityEpoch++; opening = false
        if (isOpen) close()
      },
      { capture: true, signal: handle.signal },
    )

    document.addEventListener(
      "keydown",
      (event) => {
        if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
          event.preventDefault()
          if (isOpen) close()
          else open()
          return
        }
        if (event.key === "Escape") {
          if (renamingId) {
            renamingId = ""
            refresh()
          } else if (sessionMenuId) {
            sessionMenuId = ""
            refresh()
          } else if (popup) {
            popup = ""
            refresh()
          } else if (sessionsOpen) {
            sessionsOpen = false
            refresh()
          } else if (drawerOpen) closeDrawer()
          else if (isOpen && menuOpen) closeMenu(true)
          else if (isOpen) close()
          return
        }
        if (event.key === "Tab" && isOpen && panel) {
          const nodes = [...panel.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select, [href]")]
          const first = nodes[0]
          const last = nodes[nodes.length - 1]
          if (!first || !last) return
          const active = document.activeElement
          if (!panel.contains(active) || (event.shiftKey && active === first)) {
            event.preventDefault()
            ;(event.shiftKey ? last : first).focus()
          } else if (!event.shiftKey && active === last) {
            event.preventDefault()
            first.focus()
          }
        }
      },
      { signal: handle.signal },
    )

    poll()

    // Arriving at the Console's address (after signing in or finishing the walkthrough) opens it right away.
    if (new URLSearchParams(window.location.search).has("console")) open()
  })

  const connectorRow = (item: ConnectorItem, inDrawer = false) => {
    const requestKey = connectorRequestKey(item.name)
    return (
      <div key={item.slug} class={inDrawer ? "cp-conn cp-drawer-connector" : "cp-conn"}>
        <span class="cp-conn-ic" aria-hidden="true">{item.name.slice(0, 1)}</span>
        <span class="cp-conn-name">{item.name}</span>
        {item.connected ? (
          <span class="cp-conn-on">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            Connected
          </span>
        ) : !item.available ? (
          connectors.canRequest ? (
            <button
              class="cp-conn-btn"
              type="button"
              disabled={Boolean(connectorRequestPending) || requestedConnectors.has(requestKey)}
              aria-label={"Request connector: " + item.name}
              mix={on("click", () => void requestConnector(item.name))}
            >
              {requestedConnectors.has(requestKey) ? "Requested" : connectorRequestPending === requestKey ? "Sending…" : "Request"}
            </button>
          ) : (
            <span class="cp-conn-lock">Trial</span>
          )
        ) : item.noAuth ? (
          <span class="cp-conn-lock">No sign-in</span>
        ) : (
          <a
            class="cp-conn-btn"
            href={"/settings/apps/connect?app=" + encodeURIComponent(item.slug)}
            mix={on("click", closeDrawer)}
          >
            Connect
          </a>
        )}
      </div>
    )
  }

  const connectorDirectory = (inDrawer = false) => {
    const query = connectorRequestKey(drawerSearch)
    const matches = connectors.items.filter((item) => !query || item.name.toLowerCase().includes(query) || item.slug.includes(query))
    const common = matches.filter((item) => item.common)
    const more = matches.filter((item) => !item.common)
    return (
      <>
        {connectors.state === "loading" && !connectors.items.length ? <p class={inDrawer ? "cp-drawer-status" : "cp-menu-note"}>Loading connectors…</p> : null}
        {connectors.state === "error" ? <p class={inDrawer ? "cp-drawer-status" : "cp-menu-note"}>Could not load connectors. Try again in a moment.</p> : null}
        {connectors.state === "ready" && !connectors.enabled ? <p class={inDrawer ? "cp-drawer-status" : "cp-menu-note"}>Connectors are not available right now.</p> : null}
        {connectors.enabled ? (
          <>
            {common.length ? (
              <>
                <p class={inDrawer ? "cp-drawer-group" : "cp-conn-group"}>Common</p>
                {common.map((item) => connectorRow(item, inDrawer))}
              </>
            ) : null}
            {more.length ? (
              <>
                <p class={inDrawer ? "cp-drawer-group" : "cp-conn-group"}>More connectors</p>
                {more.map((item) => connectorRow(item, inDrawer))}
              </>
            ) : null}
            {!matches.length && connectors.state === "ready" ? (
              <>
                <p class={inDrawer ? "cp-drawer-empty" : "cp-conn-empty"}>{query ? "No matching connectors." : "No connectors available."}</p>
                {connectors.canRequest && query.length <= 80 ? (
                  <button
                    class="cp-conn-btn"
                    type="button"
                    disabled={Boolean(connectorRequestPending) || requestedConnectors.has(query)}
                    mix={on("click", () => void requestConnector(drawerSearch))}
                  >
                    {requestedConnectors.has(query) ? "Requested" : connectorRequestPending === query ? "Sending…" : `Request “${drawerSearch.trim()}”`}
                  </button>
                ) : null}
                {connectors.canRequest && query.length > 80 ? (
                  <p class={inDrawer ? "cp-drawer-empty" : "cp-conn-empty"}>Connector names must be 80 characters or fewer.</p>
                ) : null}
              </>
            ) : null}
            {connectorRequestMessage ? (
              <p class={inDrawer ? "cp-drawer-status" : "cp-menu-note"} role={connectorRequestIsError ? "alert" : "status"}>
                {connectorRequestMessage}
              </p>
            ) : null}
          </>
        ) : null}
      </>
    )
  }

  const goView = (next: View) => {
    view = next
    sessionsOpen = false
    popup = ""
    menuOpen = false
    drawerSearch = ""
    if (next === "workspace-search" && Date.now() - searchAt > FRESH_MS) void searchWorkspace()
    if (next === "artifacts" && Date.now() - artifactsAt > FRESH_MS) void loadArtifacts()
    if (next === "automations" && Date.now() - schedulesAt > FRESH_MS) void loadSchedules()
    if (next === "plugins") void loadConnectors()
    refresh()
    if (next === "home") setTimeout(focusInput, 30)
  }

  const useSkill = (name: string) => {
    equipped = name
    menuOpen = false
    goView("home")
    refresh()
    setTimeout(focusInput, 30)
  }

  const togglePopup = (next: Popup) => {
    popup = popup === next ? "" : next
    menuOpen = false
    refresh()
  }

  const toggleSessions = () => {
    sessionsOpen = !sessionsOpen
    refresh()
  }

  // Alternating the name restarts the stretch animation each time the highlight moves.
  let dockLast = -1
  let dockSide = ""
  const dockFlow = (at: number) => {
    if (at !== dockLast) {
      if (dockLast >= 0) dockSide = dockSide === "a" ? "b" : "a"
      dockLast = at
    }
    return dockSide
  }

  // Slot the glass highlight sits under; slot 0 is the "back to the site" button.
  const dockIndex = () => {
    if (isGuest) return view === "home" ? 1 : -1
    if (sessionsOpen) return 6
    const at = ["home", "workspace-search", "automations", "artifacts", "plugins"].indexOf(view)
    return at < 0 ? -1 : at + 1
  }

  const fillDraft = (text: string) => {
    if (view !== "home" && view !== "automations") view = "home"
    setDraft(text)
    refresh()
    focusInput()
  }

  const initial = () => (userName.trim()[0] ?? "?").toUpperCase()

  const pick = (pool: string[]) => [0, 1, 2].map((i) => pool[(ideaSeed * 3 + i) % pool.length]).filter((v, i, all) => all.indexOf(v) === i)

  // Chat / Code pill in the bottom left of the message box. The white thumb slides to the chosen side.
  // Switching can rebuild the message box (each mode has its own layout), so the slide is started from here
  // after the next render rather than left to a CSS transition on an element that may be brand new.
  let modeThumb: HTMLElement | null = null
  const setMode = (next: Mode) => {
    if (next === mode) return
    const from = next === "computer" ? "translateX(0)" : "translateX(100%)"
    const to = next === "computer" ? "translateX(100%)" : "translateX(0)"
    mode = next
    if (next === "computer") {
      computerHint = false
      try {
        localStorage.setItem(MODE_HINT_KEY, "1")
      } catch {}
      savePrefs({ hint: "seen" })
    }
    try {
      localStorage.setItem(MODE_KEY, next)
    } catch {}
    savePrefs({ mode: next })
    refresh()
    handle.queueTask(() => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
      modeThumb?.animate([{ transform: from }, { transform: to }], { duration: 420, easing: "cubic-bezier(.34,1.4,.5,1)" })
    })
    setTimeout(focusInput, 30)
  }

  const modeSwitch = () => (
    <div class={mode === "computer" ? "cx-modes computer" : "cx-modes"} role="tablist" aria-label="Mode">
      <span class="cx-modes-thumb" aria-hidden="true" mix={ref((node) => { modeThumb = node as HTMLElement })} />
      {([["search", "Chat", ICON.chat], ["computer", "Code", ICON.prompt]] as const).map(([m, label, icon]) => (
        <button key={m} type="button" role="tab" aria-selected={mode === m ? "true" : "false"} title={m === "search" ? "Chat — ask questions or start work" : "Code — give tasks to a sandboxed machine"} mix={on("click", () => setMode(m))}>
          {ic(icon)}
          {label}
        </button>
      ))}
    </div>
  )

  // The message box, shared by the home page and the Automations page.
  const composer = (o: { dock?: boolean; auto?: boolean } = {}) => {
    // A guest chooses about cookies first (the choice decides how their free messages are counted).
    const guestLocked = loaded && (isGuest ? !consent : Boolean(userId) && !storageChoice())
    const inputDisabled = chatBusy || busy || guestLocked
    const value = draft().trim()
    // Search has no shell to open files with; attaching is for tasks that can use files
    // (Automations, and the Code mode on the main screen).
    const canAttach = (userPlan === "trial" || userPlan === "free") && (view === "automations" || view === "home")
    const dir = o.dock ? "up" : "down"
    const placeholder = guestLocked
      ? "Choose a cookie option to start"
      : isGuest
        ? "Ask anything about Controller…"
        : view === "home" && mode === "computer"
          ? "Describe a computing task — run code, work with files, build something…"
          : o.auto
            ? "Or type what you want your automation to do"
            : "Ask or do anything…"
    return (
      <div class="cx-composer">
        <div class="cx-tray">
          <form class={value ? "cp-head cx-box ready" : "cp-head cx-box"} autoComplete="off" mix={on("submit", (event) => submit(event))}>
            {attachments.length || uploading ? (
              <div class="cx-files" aria-label="Attached files">
                {attachments.map((file) => (
                  <span class="cp-file">
                    {ic(ICON.doc)}
                    <span class="cp-file-name" title={file.name}>{file.name}</span>
                    <span class="cp-file-size">{fmtSize(file.size)}</span>
                    <button class="cp-file-x" type="button" aria-label={"Remove " + file.name} mix={on("click", () => removeAttachment(file.id))}>
                      {ic(ICON.x)}
                    </button>
                  </span>
                ))}
                {uploading ? <span class="cp-file busy">{"Attaching…"}</span> : null}
              </div>
            ) : null}
            <textarea
              class="cx-ta"
              rows={1}
              maxLength={2000}
              placeholder={placeholder}
              aria-label="Message"
              disabled={inputDisabled}
              mix={[
                on("input", (event) => {
                  chatDraft = event.currentTarget.value
                  refresh()
                }),
                on("keydown", (event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }),
                ref((node) => {
                  input = node
                  node.value = draft()
                  handle.queueTask(autosize)
                }),
              ]}
            />
            <div class="cx-tools">
              {isGuest ? null : (
              <div class="cx-plus-wrap">
                <button
                  class="cx-plus"
                  type="button"
                  aria-label="Skills, connectors and files"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen ? "true" : "false"}
                  mix={[
                    ref((node) => {
                      plusBtn = node
                    }),
                    on("click", () => {
                      menuOpen = !menuOpen
                      menuView = "main"
                      popup = ""
                      // Reloaded each time the menu opens so a connection made meanwhile shows as connected.
                      if (menuOpen) void loadConnectors(true)
                      refresh()
                    }),
                  ]}
                >
                  {ic(ICON.plus)}
                </button>
                {menuOpen ? (
                  <div class={"cx-menu " + dir + (menuView === "connectors" ? " wide" : "")} role="menu" aria-label="Skills, connectors and files">
                    {menuView === "connectors" ? (
                      <>
                        <button class="cx-item" type="button" mix={on("click", () => { menuView = "main"; refresh() })}>
                          {ic(ICON.back)}
                          <span>Connectors</span>
                        </button>
                        <hr />
                        <input
                          class="cx-conn-search"
                          type="search"
                          placeholder="Search connectors"
                          aria-label="Search connectors"
                          value={drawerSearch}
                          mix={on("input", (event) => {
                            drawerSearch = event.currentTarget.value
                            refresh()
                          })}
                        />
                        <div class="cx-conn-list">{connectorDirectory()}</div>
                        <hr />
                        <a class="cx-item" role="menuitem" href="/settings?apps=1">
                          <span>Manage connectors</span>
                          {ic(ICON.right, "cx-chev-r")}
                        </a>
                      </>
                    ) : menuView === "skills" ? (
                      <>
                        <button class="cx-item" type="button" mix={on("click", () => { menuView = "main"; refresh() })}>
                          {ic(ICON.back)}
                          <span>Skills</span>
                        </button>
                        <hr />
                        {SKILLS.map((skill) => (
                          <button key={skill.name} class="cx-item" type="button" role="menuitem" title={skill.text} mix={on("click", () => useSkill(skill.name))}>
                            <span>{skill.name}</span>
                          </button>
                        ))}
                      </>
                    ) : (
                      <>
                        <button class="cx-item" type="button" role="menuitem" mix={on("click", () => { menuView = "skills"; refresh() })}>
                          {ic(ICON.sparkle)}
                          <span>Skills</span>
                          {ic(ICON.right, "cx-chev-r")}
                        </button>
                        <button class="cx-item" type="button" role="menuitem" mix={on("click", openConnectors)}>
                          {ic(ICON.plug)}
                          <span>Connectors</span>
                          {ic(ICON.right, "cx-chev-r")}
                        </button>
                        {canAttach ? (
                          <button class="cx-item" type="button" role="menuitem" mix={on("click", () => {
                            if (view === "home" && mode === "search") setMode("computer")
                            fileInput?.click()
                          })}>
                            {ic(ICON.paperclip)}
                            <span>Add files</span>
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                ) : null}
                <input
                  class="cx-file-input"
                  type="file"
                  multiple
                  tabindex={-1}
                  aria-hidden="true"
                  accept="text/*,.csv,.tsv,.json,.md,.log,.yaml,.yml,.xml,.sql,.py,.js,.ts,.tsx,.jsx,.html,.css,.sh,.toml,.ini,.txt"
                  mix={[
                    ref((node) => {
                      fileInput = node
                    }),
                    on("change", (event) => {
                      void attachFiles((event.currentTarget as HTMLInputElement).files)
                    }),
                  ]}
                />
              </div>
              )}
              <div class="cx-tools-r">
                <button class="cx-send" type="submit" aria-label="Send message" title="Send" disabled={inputDisabled || !value}>
                  {ic(ICON.up)}
                </button>
              </div>
            </div>
          </form>
          {!isGuest && view === "home" ? (
            <div class="cx-under">
              {modeSwitch()}
              {equipped && view === "home" ? (
                <button type="button" class="cx-skill" aria-label={"Remove skill: " + equipped} title="Remove skill" mix={on("click", () => { equipped = ""; refresh() })}>
                  {ic(ICON.sparkle)}
                  {equipped}
                  {ic(ICON.x)}
                </button>
              ) : null}
              {mode === "search" && computerHint ? (
                <button type="button" class="cx-mode-hint" title="Code runs tasks on a sandboxed machine" mix={on("click", () => setMode("computer"))}>
                  Try Code
                </button>
              ) : null}
              {!o.dock && !o.auto ? (
                <button type="button" mix={on("click", () => goView("plugins"))}>
                  {ic(ICON.plug)}
                  Connectors
                </button>
              ) : null}
            </div>
          ) : !o.dock && !o.auto && !isGuest ? (
            <div class="cx-under">
              <button type="button" mix={on("click", () => goView("plugins"))}>
                {ic(ICON.plug)}
                Connectors
              </button>
            </div>
          ) : (
            <div class="cx-under-gap" />
          )}
        </div>
        <p class={hint ? (hintIsError ? "cp-hint on err" : "cp-hint on") : "cp-hint"} role="status">
          {hint}
        </p>
      </div>
    )
  }

  const chips = () => {
    const pool = isGuest ? GUEST_IDEAS : [...IDEAS_ASK, ...IDEAS_TASK, ...(discord.connected ? IDEAS_DISCORD : [])]
    const icons = [ICON.sparkle, ICON.globe, ICON.doc]
    return (
      <div class="cx-chips">
        {pick(pool).map((idea, i) => (
          <button key={idea} class="cx-chip" type="button" title={idea} mix={on("click", () => fillDraft(idea))}>
            {ic(icons[i % icons.length])}
            <span>{idea}</span>
          </button>
        ))}
        <button class="cx-shuffle" type="button" aria-label="Show other ideas" mix={on("click", () => { ideaSeed++; refresh() })}>
          {ic(ICON.shuffle)}
        </button>
      </div>
    )
  }

  const setupCard = () => {
    if (!loaded || connectors.state !== "ready") return null
    const steps = [
      { label: "Connect your apps", done: connectors.items.some((c) => c.connected), go: () => goView("plugins") },
      { label: "Start your first task", done: items.length > 0 || runSessions.length > 0, go: () => focusInput() },
      { label: "Schedule a task", done: schedules.length > 0, go: () => goView("automations") },
    ]
    const done = steps.filter((s) => s.done).length
    if (done === steps.length) return null
    const faces = connectors.items.filter((c) => c.common).slice(0, 3)
    const circ = 2 * Math.PI * 8
    return (
      <section class="cx-setup" aria-label="Set up Controller">
        <div class="cx-setup-head">
          <span>Set up Controller</span>
          <span class="cx-ring">
            {done} / {steps.length}
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="8" fill="none" stroke="#e6e6e6" stroke-width="3" />
              <circle cx="10" cy="10" r="8" fill="none" stroke="#2f6fed" stroke-width="3" stroke-linecap="round" stroke-dasharray={`${(circ * done) / steps.length} ${circ}`} />
            </svg>
          </span>
        </div>
        <ul>
          {steps.map((step, index) => (
            <li key={step.label} class={step.done ? "cx-done" : undefined}>
              <button type="button" mix={on("click", step.go)}>
                <span class="cx-tick">{ic(ICON.check)}</span>
                <span>{step.label}</span>
                {index === 0 && faces.length ? (
                  <span class="cx-faces" aria-hidden="true">
                    {faces.map((c) => (
                      <i>{c.name.slice(0, 1)}</i>
                    ))}
                  </span>
                ) : (
                  ic(ICON.right, "cx-go")
                )}
              </button>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  const homeView = () => {
    // Picking a run in the sidebar brings the overview back so the run is in view.
    const chatThread = (messages.length > 0 || chatBusy) && !selectedSessionId
    if (chatThread) {
      return (
        <div class="cx-thread">
          <section
            class="cx-list cp-list"
            aria-live="polite"
            aria-label="Conversation"
            mix={ref((node) => {
              listEl = node
            })}
          >
            {chatView()}
          </section>
          <div class="cx-compose-dock">
            {guestBlock() ?? composer({ dock: true })}
            {guestConsent()}
            {guestNote()}
          </div>
        </div>
      )
    }
    if (isGuest) {
      return (
        <div class="cx-hero">
          <div class="cx-mark">{ic(ICON.search)}</div>
          <h1 class="cx-h1">What do you want to know?</h1>
          <p class="cx-sub">Ask a question and get an answer researched on the web.</p>
          {guestBlock() ?? composer()}
          {guestConsent()}
          {guestNote()}
          {guestOver ? null : chips()}
        </div>
      )
    }
    const computer = mode === "computer"
    return (
      <div class="cx-hero">
        <div class="cx-mark">{ic(computer ? ICON.code : ICON.monitor)}</div>
        <h1 class="cx-h1">{computer ? "What should we build?" : "What should we work on?"}</h1>
        <p class="cx-sub">{computer ? "Runs in a sandbox and uses AI credits." : "Describe a goal and follow each step as the agent works."}</p>
        {composer()}
        {computer ? computerChips() : chips()}
        {setupCard()}
        <section class="cx-task cp-list" aria-live="polite" aria-label="Sessions">
          {taskView()}
        </section>
      </div>
    )
  }

  const COMPUTER_IDEAS = [
    { title: "Crunch some data", text: "Summarise a CSV or JSON file you attach", prompt: "Summarise the attached file: totals, averages and anything notable.", icon: ICON.doc },
    { title: "Run some code", text: "Write and run a script in the sandbox", prompt: "Write a Python script that solves the following and show me the output.", icon: ICON.code },
    { title: "Build a small tool", text: "A script or page you can download afterwards", prompt: "Build me a small command-line tool that ", icon: ICON.monitor },
  ]

  const computerChips = () => (
    <div class="cx-sugg">
      {COMPUTER_IDEAS.map((idea) => (
        <button key={idea.title} type="button" mix={on("click", () => fillDraft(idea.prompt))}>
          {ic(idea.icon)}
          <b>{idea.title}</b>
          <span>{idea.text}</span>
        </button>
      ))}
    </div>
  )

  const workspaceSearchView = () => (
    <div class="cx-page cx-workspace-search">
      <h1 class="cx-page-h">Search workspace</h1>
      <div class="cx-field" style={{ marginTop: "20px" }}>
        {ic(ICON.search)}
        <input type="search" aria-label="Search sessions and artifacts" placeholder="Search sessions and artifacts" maxLength={200} value={workspaceQuery} mix={on("input", (event) => updateWorkspaceQuery(event.currentTarget.value))} />
      </div>
      {workspaceSearchError ? <p role="alert">{workspaceSearchError} <button class="cx-btn-line" type="button" mix={on("click", () => void searchWorkspace(workspaceSearchRetryMore))}>Retry</button></p> : null}
      <div class="cx-workspace-results" aria-live="polite" aria-busy={workspaceSearchLoading ? "true" : "false"}>
        {workspaceResults.map((result) => (
          <button key={result.entryType + ":" + result.id} class="cx-workspace-result" type="button" disabled={busy || chatBusy} mix={on("click", () => {
            if (result.entryType === "artifact" && result.runId) openArtifact({ name: result.title, href: `/api/controller/agent/output/${encodeURIComponent(result.runId)}/${encodeURIComponent(result.id)}` })
            else openRunSession({ id: result.id, prompt: result.prompt, title: result.title, status: result.status, kind: result.entryType === "chat" ? "chat" : result.entryType === "blueprint" ? "blueprint" : "agent", ts: result.ts })
          })}>
            <small>{result.entryType === "artifact" ? "Artifact" : result.entryType === "chat" ? "Conversation" : "Run"} · {stamp(result.ts)}</small>
            <b>{result.title}</b>
            <span>{result.snippet}</span>
          </button>
        ))}
        {workspaceSearchLoading && !searchAt && !workspaceResults.length ? placeholder("Searching") : !workspaceResults.length && !workspaceSearchError ? <div class="cx-empty">
          <b>{workspaceQuery.trim() ? "No matches" : "Nothing saved yet"}</b>
          <p>{workspaceQuery.trim() ? "Try a shorter phrase or a filename." : "Your saved sessions and generated files will appear here."}</p>
        </div> : null}
      </div>
      {workspaceCursor ? <button class="cx-btn-line" type="button" disabled={workspaceSearchLoading} mix={on("click", () => void searchWorkspace(true))}>Load more</button> : null}
    </div>
  )

  const cadenceOf = (d: Draft) => ({
    kind: d.kind,
    run_at: d.runAt,
    weekday: d.kind === "weekly" ? d.weekday : null,
    interval_minutes: d.kind === "interval" ? d.every * UNIT_MINUTES[d.unit] : null,
  })
  const editAutomation = (schedule: ScheduleItem) => {
    const [every, unit] = splitInterval(schedule.interval_minutes || 60)
    const next: Draft = {
      id: schedule.id, prompt: schedule.prompt, kind: schedule.kind,
      runAt: schedule.kind === "interval" ? "09:00" : schedule.run_at,
      weekday: schedule.weekday ?? 1, every, unit, cadence: "", saving: false, error: "",
    }
    next.cadence = JSON.stringify(cadenceOf(next))
    editing = editing?.id === schedule.id ? null : next
    refresh()
  }
  const patchEdit = (change: Partial<Draft>) => {
    if (editing) Object.assign(editing, change)
    refresh()
  }
  const saveAutomation = async () => {
    const d = editing
    if (!d || d.saving) return
    const cadence = cadenceOf(d)
    const minutes = cadence.interval_minutes
    const problem = !d.prompt.trim() ? "Write what the automation should do."
      : d.kind === "interval" && !(Number.isInteger(minutes) && minutes! >= 5 && minutes! <= 10080) ? "Choose an interval from 5 minutes to 7 days."
      : d.kind !== "interval" && !d.runAt ? "Choose a time." : ""
    if (problem) return patchEdit({ error: problem })
    const identity = consoleCache.ticket()
    patchEdit({ saving: true, error: "" })
    try {
      const body = { id: d.id, prompt: d.prompt.trim(), ...(JSON.stringify(cadence) === d.cadence ? {} : cadence) }
      const r = await api("/api/controller/schedules/update", { method: "POST", body, signal: handle.signal })
      if (!consoleCache.sameIdentity(identity) || handle.signal.aborted) return
      if (!r.ok) { d.saving = false; d.error = reason(r, "Could not save your changes.") }
      else {
        if (editing === d) editing = null
        automationMessages.set(d.id, "Changes saved.")
        await loadSchedules()
      }
    } catch {
      if (consoleCache.sameIdentity(identity)) { d.saving = false; d.error = "Could not reach the server. Try saving again." }
    }
    if (!handle.signal.aborted) refresh()
  }
  const toggleAutomation = async (schedule: ScheduleItem) => {
    if (togglingSchedules.has(schedule.id)) return
    const identity = consoleCache.ticket()
    const enabled = schedule.enabled === false
    togglingSchedules.add(schedule.id)
    automationMessages.delete(schedule.id)
    refresh()
    try {
      const r = await api("/api/controller/schedules/toggle", { method: "POST", body: { id: schedule.id, enabled }, signal: handle.signal })
      if (!consoleCache.sameIdentity(identity) || handle.signal.aborted) return
      if (r.ok) await loadSchedules()
      else automationMessages.set(schedule.id, reason(r, enabled ? "Could not resume this automation." : "Could not pause this automation."))
    } catch {
      if (consoleCache.sameIdentity(identity)) networkError()
    } finally {
      if (consoleCache.sameIdentity(identity)) { togglingSchedules.delete(schedule.id); if (!handle.signal.aborted) refresh() }
    }
  }
  const editForm = (d: Draft, tz: string) => (
    <form class="cx-auto-edit" aria-label="Edit automation" mix={on("submit", (event) => { event.preventDefault(); void saveAutomation() })}>
      <label class="cx-auto-wide">Task
        <textarea rows={3} maxLength={2000} value={d.prompt} mix={on("input", (event) => patchEdit({ prompt: (event.currentTarget as HTMLTextAreaElement).value }))} />
      </label>
      <label>Repeats
        <select mix={on("change", (event) => patchEdit({ kind: (event.currentTarget as HTMLSelectElement).value }))}>
          {[["daily", "Every day"], ["weekdays", "Every weekday"], ["weekly", "Every week"], ["interval", "At an interval"]].map(([value, label]) => <option key={value} value={value} selected={d.kind === value}>{label}</option>)}
        </select>
      </label>
      {d.kind === "weekly" ? <label>Day
        <select mix={on("change", (event) => patchEdit({ weekday: Number((event.currentTarget as HTMLSelectElement).value) }))}>
          {DAY_LABELS.map((day, index) => <option key={day} value={String(index)} selected={d.weekday === index}>{day}</option>)}
        </select>
      </label> : null}
      {d.kind === "interval" ? [
        <label key="every">Every
          <input type="number" min="1" step="1" value={String(d.every)} mix={on("input", (event) => patchEdit({ every: Number((event.currentTarget as HTMLInputElement).value) }))} />
        </label>,
        <label key="unit">Unit
          <select mix={on("change", (event) => patchEdit({ unit: (event.currentTarget as HTMLSelectElement).value as Draft["unit"] }))}>
            {Object.keys(UNIT_MINUTES).map((unit) => <option key={unit} value={unit} selected={d.unit === unit}>{unit}</option>)}
          </select>
        </label>,
      ] : <label key="time">Time ({tz})
        <input type="time" value={d.runAt} mix={on("input", (event) => patchEdit({ runAt: (event.currentTarget as HTMLInputElement).value }))} />
      </label>}
      {d.error ? <p class="cx-auto-wide" role="alert">{d.error}</p> : null}
      <div class="cx-auto-wide cx-automation-actions">
        <button class="cx-btn-dark" type="submit" disabled={d.saving}>{d.saving ? "Saving…" : "Save changes"}</button>
        <button class="cx-btn-line" type="button" mix={on("click", () => { editing = null; refresh() })}>Cancel</button>
      </div>
    </form>
  )
  const automationStatus = (status: string) => ({ queued: "Queued", planning: "Starting", processing: "Running", awaiting_approval: "Waiting", completed: "Completed", failed: "Failed", skipped: "Not started", cancelled: "Cancelled", interrupted: "Start status unknown", unavailable: "Run history removed" } as Record<string,string>)[status] ?? status
  const openAutomationRun = (schedule: ScheduleItem, attempt: ScheduleAttempt) => {
    if (attempt.runId) openRunSession({ id: attempt.runId, prompt: schedule.prompt, status: attempt.status, kind: attempt.runKind ?? "agent", ts: Date.parse(attempt.createdAt) })
  }
  const automationsView = () => (
    <div class="cx-page cx-automations-minimal">
      <div class="cx-automation-toolbar">
        <h1 class="cx-page-h">Automations</h1>
        <span class="grow" />
        <button class="cx-btn-dark" type="button" disabled={busy || chatBusy || uploading > 0} mix={on("click", createAutomation)}>New automation</button>
      </div>
      {automationComposer ? <section class="cx-automation-create" aria-label="Create automation">
        {composer({ auto: true })}
        <button class="cx-btn-line" type="button" disabled={busy} mix={on("click", () => { automationComposer = false; refresh() })}>Close</button>
      </section> : null}
      {schedulesError ? <p role="alert">{schedulesError} <button class="cx-btn-line" type="button" disabled={schedulesLoading} mix={on("click", () => void loadSchedules())}>Retry</button></p> : null}
      {schedulesLoading && !schedulesAt && !schedules.length ? placeholder("Loading automations") : null}
      {schedulesAt && !schedules.length && !schedulesError ? <div class="cx-empty">
        <b>No automations yet</b>
        <p>Try “every weekday at 9am: summarize project updates” or “every 2 hours: check for new issues”.</p>
      </div> : null}
      <div class="cx-auto-list" aria-label="Your automations">
        {schedules.map((schedule) => {
          const latest = schedule.recent?.[0]
          const active = latest && activeScheduleAttempt(latest.status)
          const paused = schedule.enabled === false
          return <section class={paused ? "cx-automation-item is-paused" : "cx-automation-item"} key={schedule.id}>
            <div class="cx-auto-row">
              <div>
                <p>{schedule.prompt}</p>
                <small>{scheduleWhen(schedule)} ({schedule.tz}) · {paused ? "Paused" : `Next ${new Date(schedule.next_run_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}</small>
                {latest ? <small class="cx-automation-outcome">{automationStatus(latest.status)} · {stamp(Date.parse(latest.createdAt))}{latest.detail ? ` · ${latest.detail}` : ""}</small> : <small class="cx-automation-outcome">No recorded runs yet</small>}
              </div>
              <div class="cx-automation-actions">
                <button class="cx-btn-line" type="button" disabled={runningSchedules.has(schedule.id) || Boolean(active) || cancellingSchedules.has(schedule.id)} mix={on("click", () => void runAutomation(schedule))}>{runningSchedules.has(schedule.id) ? "Starting…" : "Run now"}</button>
                <button class="cx-btn-line" type="button" disabled={togglingSchedules.has(schedule.id) || cancellingSchedules.has(schedule.id)} mix={on("click", () => void toggleAutomation(schedule))}>{paused ? "Resume" : "Pause"}</button>
                <button class="cx-btn-line" type="button" aria-expanded={editing?.id === schedule.id ? "true" : "false"} mix={on("click", () => editAutomation(schedule))}>Edit</button>
                <button class="cx-btn-line" type="button" aria-expanded={expandedAutomations.has(schedule.id) ? "true" : "false"} mix={on("click", () => { if (expandedAutomations.has(schedule.id)) expandedAutomations.delete(schedule.id); else expandedAutomations.add(schedule.id); refresh() })}>History</button>
                <button class="op-cancel" type="button" disabled={cancellingSchedules.has(schedule.id)} aria-label={"Delete automation: " + schedule.prompt} mix={on("click", () => void deleteSchedule(schedule.id))}>Delete</button>
              </div>
            </div>
            {editing?.id === schedule.id ? editForm(editing, schedule.tz) : null}
            {automationMessages.get(schedule.id) ? <p class="cx-side-note" role="status">{automationMessages.get(schedule.id)}</p> : null}
            {latest?.status === "interrupted" ? <p class="cx-side-note">Check Sessions before starting another run; the previous start outcome is unknown.</p> : null}
            {expandedAutomations.has(schedule.id) ? <div class="cx-automation-history">
              {schedule.recent?.length ? schedule.recent.map((attempt) => <div key={attempt.id}>
                <span>{automationStatus(attempt.status)} · {stamp(Date.parse(attempt.createdAt))} · {attempt.trigger === "manual" ? "Manual" : "Scheduled"}</span>
                {attempt.detail ? <p>{attempt.detail}</p> : null}
                {attempt.runId && attempt.status !== "unavailable" ? <button class="cx-btn-line" type="button" disabled={busy || chatBusy} mix={on("click", () => openAutomationRun(schedule,attempt))}>Open run</button> : null}
              </div>) : <p class="cx-side-note">History starts with runs launched after this update.</p>}
            </div> : null}
          </section>
        })}
      </div>
    </div>
  )

  const artifactList = () => accountArtifacts.map(file => ({
    kind: "created" as const, id: file.id, name: file.name, size: file.size, ts: file.ts,
    href: `/api/controller/agent/output/${encodeURIComponent(file.runId)}/${encodeURIComponent(file.id)}`,
  }))

  const openArtifact = (a: { name: string; href: string }) => {
    previewController?.abort()
    const controller = new AbortController()
    previewController = controller
    const request = ++previewRequest
    const identity = consoleCache.ticket()
    artPreview = { name: a.name, href: a.href, text: "", loading: true }
    refresh()
    fetch(a.href, { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(r => r.ok ? r.text() : Promise.reject(new Error(String(r.status))))
      .then(text => {
        if (request === previewRequest && !handle.signal.aborted && consoleCache.sameIdentity(identity) && artPreview) {
          artPreview = { ...artPreview, text, loading: false }; refresh()
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && request === previewRequest && !handle.signal.aborted && consoleCache.sameIdentity(identity) && artPreview) {
          artPreview = { ...artPreview, text: "", loading: false, error: "Could not load this file. Try again." }; refresh()
        }
      })
  }

  const artifactsView = () => {
    const list = artifactList()
    return (
      <div class="cx-page">
        <h1 class="cx-page-h">Artifacts</h1>
        <div class="cx-field" style={{ marginTop: "22px" }}>
          {ic(ICON.search)}
          <input type="search" placeholder="Search artifacts" aria-label="Search artifacts" maxLength={200} value={artSearch} mix={on("input", (event) => updateArtifactQuery(event.currentTarget.value))} />
        </div>
        <div class="cx-tools-bar">
          <span class="grow" />
          <button class="cx-iconpill" type="button" aria-label={artNewest ? "Sorted newest first. Switch to oldest first." : "Sorted oldest first. Switch to newest first."} title={artNewest ? "Newest first" : "Oldest first"} mix={on("click", () => { artNewest = !artNewest; clearTimeout(artifactsTimer); void loadArtifacts() })}>
            {ic(ICON.filter)}
          </button>
          <div class="cx-viewtog" role="group" aria-label="Layout">
            <button type="button" aria-label="Grid" aria-pressed={artLayout === "grid" ? "true" : "false"} mix={on("click", () => { artLayout = "grid"; refresh() })}>{ic(ICON.grid)}</button>
            <button type="button" aria-label="List" aria-pressed={artLayout === "list" ? "true" : "false"} mix={on("click", () => { artLayout = "list"; refresh() })}>{ic(ICON.rows)}</button>
          </div>
        </div>
        {list.length ? (
          <div class={artLayout === "list" ? "cx-art-grid list" : "cx-art-grid"}>
            {list.map((a) => {
              const body = (
                <>
                  <span class="cx-art-ic">{ic(ICON.doc)}</span>
                  <div>
                    <b title={a.name}>{a.name}</b>
                    <small>{fmtSize(a.size)} · {stamp(a.ts)}</small>
                  </div>
                </>
              )
              return a.href ? (
                <button key={a.id} class="cx-art" type="button" mix={on("click", () => openArtifact(a))}>
                  {body}
                </button>
              ) : (
                <div key={a.id} class="cx-art">
                  {body}
                </div>
              )
            })}
          </div>
        ) : (
          (artifactsLoading && !artifactsAt) || artifactsError ? null : <div class="cx-empty-big">
            {ic(ICON.shapes)}
            <h3>{artSearch.trim() ? "No matching artifacts" : "No artifacts"}</h3>
            <p>Files Controller creates will appear here.</p>
            <button class="cx-btn-dark" type="button" disabled={busy || chatBusy || uploading > 0} mix={on("click", startNewSession)}>
              Create an artifact
            </button>
          </div>
        )}
        {artifactsLoading && !artifactsAt && !accountArtifacts.length ? placeholder("Loading artifacts") : null}
        {artifactsError ? <p role="alert">{artifactsError} <button class="cx-btn-line" type="button" mix={on("click", () => void loadArtifacts(artifactsRetryMore))}>Retry</button></p> : null}
        {artifactsCursor && !artifactsError ? <button class="cx-btn-line" type="button" disabled={artifactsLoading} mix={on("click", () => void loadArtifacts(true))}>Load more</button> : null}
      </div>
    )
  }

  const pluginsView = () => {
    const query = connectorRequestKey(pluginSearch)
    const matches = connectors.items
      .filter((c) => !query || c.name.toLowerCase().includes(query) || c.slug.includes(query))
      .filter((c) => pluginScope === "discover" || c.connected)
      .filter((c) => pluginCat === "all" || (pluginCat === "common" ? c.common : !c.common))
    const common = matches.filter((c) => c.common)
    const more = matches.filter((c) => !c.common)
    const card = (item: ConnectorItem) => {
      const requestKey = connectorRequestKey(item.name)
      return (
        <article class="cx-card" key={item.slug}>
          <span class="cx-card-ic" aria-hidden="true">{item.name.slice(0, 1)}</span>
          <div>
            <b>{item.name}{item.connected ? ic(ICON.check) : null}</b>
            <p>{connectorBlurb(item)}</p>
            {item.common && !item.connected ? <span class="cx-tag">Popular {ic(ICON.external)}</span> : null}
          </div>
          {item.connected ? (
            <span class="cx-card-act ok text" title="Connected">{ic(ICON.check)}</span>
          ) : !item.available ? (
            connectors.canRequest ? (
              <button class="cx-card-act text" type="button" disabled={Boolean(connectorRequestPending) || requestedConnectors.has(requestKey)} aria-label={"Request connector: " + item.name} mix={on("click", () => void requestConnector(item.name))}>
                {requestedConnectors.has(requestKey) ? "Requested" : connectorRequestPending === requestKey ? "Sending…" : "Request"}
              </button>
            ) : (
              <span class="cx-card-act text">Trial</span>
            )
          ) : item.noAuth ? (
            <span class="cx-card-act text">No sign-in</span>
          ) : (
            <a class="cx-card-act" href={"/settings/apps/connect?app=" + encodeURIComponent(item.slug)} aria-label={"Connect " + item.name}>
              {ic(ICON.plus)}
            </a>
          )}
        </article>
      )
    }
    return (
      <div class="cx-page">
        <div class="cx-page-head">
          <div>
            <h1 class="cx-page-h">Connectors</h1>
          </div>
          <a class="cx-btn-dark" href="/settings?apps=1">
            {ic(ICON.plug)}
            Manage connectors
          </a>
        </div>
        {pluginTab === "skills" ? null : (
        <div class="cx-field">
          {ic(ICON.search)}
          <input type="search" placeholder="Search connectors" aria-label="Search connectors" value={pluginSearch} mix={on("input", (event) => { pluginSearch = event.currentTarget.value; refresh() })} />
        </div>
        )}
        <div class="cx-chiprow">
          <div class="cx-tabs" role="tablist" aria-label="Type">
            <button type="button" role="tab" aria-selected={pluginTab === "plugins" ? "true" : "false"} mix={on("click", () => { pluginTab = "plugins"; refresh() })}>Connectors</button>
            <button type="button" role="tab" aria-selected={pluginTab === "skills" ? "true" : "false"} mix={on("click", () => { pluginTab = "skills"; refresh() })}>Skills</button>
          </div>
          {pluginTab === "skills" ? null : (
            <>
          <span class="cx-sep" />
          <div class="cx-tabs" role="tablist" aria-label="Scope">
            <button type="button" role="tab" aria-selected={pluginScope === "discover" ? "true" : "false"} mix={on("click", () => { pluginScope = "discover"; refresh() })}>Discover</button>
            <button type="button" role="tab" aria-selected={pluginScope === "installed" ? "true" : "false"} mix={on("click", () => { pluginScope = "installed"; refresh() })}>Installed</button>
          </div>
          <label class="cx-select">
            <select aria-label="Category" mix={on("change", (event) => { pluginCat = event.currentTarget.value as typeof pluginCat; refresh() })}>
              <option value="all" selected={pluginCat === "all"}>All categories</option>
              <option value="common" selected={pluginCat === "common"}>Popular</option>
              <option value="more" selected={pluginCat === "more"}>More connectors</option>
            </select>
            {ic(ICON.down)}
          </label>
            </>
          )}
        </div>
        {pluginTab === "skills" ? (
          <div class="cx-cards">
            {SKILLS.map((skill) => (
              <div key={skill.name} class="cx-card">
                <div>
                  <b>{skill.name}</b>
                  <p>{skill.text}</p>
                </div>
                <button class="cx-btn-line" type="button" aria-label={"Use " + skill.name} mix={on("click", () => useSkill(skill.name))}>Use</button>
              </div>
            ))}
          </div>
        ) : (
          <>
            {connectors.state === "loading" && !connectors.items.length ? placeholder("Loading connectors") : null}
            {connectors.state === "error" ? (
              <div class="cx-empty-big">
                {ic(ICON.sparkle)}
                <h3>Could not load connectors</h3>
                <p>Check your connection, then try again.</p>
                <button class="cx-btn-dark" type="button" mix={on("click", () => void loadConnectors(true))}>Try again</button>
              </div>
            ) : null}
            {connectors.state === "ready" && !connectors.enabled ? (
              <div class="cx-empty-big">
                {ic(ICON.sparkle)}
                <h3>Connectors are not available yet</h3>
                <p>Connected apps are switched off right now. Web search, code and file uploads still work.</p>
              </div>
            ) : null}
            {common.length ? (
              <>
                <h2 class="cx-cat">Popular</h2>
                <div class="cx-cards">{common.map(card)}</div>
              </>
            ) : null}
            {more.length ? (
              <>
                <h2 class="cx-cat">More connectors</h2>
                <div class="cx-cards">{more.map(card)}</div>
              </>
            ) : null}
            {connectors.state === "ready" && connectors.enabled && !matches.length ? (
              <div class="cx-empty-big">
                {ic(ICON.plug)}
                <h3>{pluginScope === "installed" ? "Nothing connected yet" : "No matching connectors"}</h3>
                <p>{pluginScope === "installed" ? "Connect an app from Discover and it will show up here." : "Try a different search."}</p>
                {connectors.canRequest && pluginScope === "discover" && query && query.length <= 80 ? (
                  <button class="cx-btn-dark" type="button" disabled={Boolean(connectorRequestPending) || requestedConnectors.has(query)} mix={on("click", () => void requestConnector(pluginSearch))}>
                    {requestedConnectors.has(query) ? "Requested" : `Request “${pluginSearch.trim()}”`}
                  </button>
                ) : null}
              </div>
            ) : null}
            {connectorRequestMessage ? (
              <p class="cp-empty" role={connectorRequestIsError ? "alert" : "status"}>
                {connectorRequestMessage}
              </p>
            ) : null}
          </>
        )}
      </div>
    )
  }

  return () => {
    const trial = userPlan === "trial"
    const search = drawerSearch.trim().toLowerCase()
    const visibleSessions = runSessions.filter((session) => !search || sessionName(session).toLowerCase().includes(search))
    const shownSessions = sessionsExpanded || search ? visibleSessions : visibleSessions.slice(0, SESSIONS_SHOWN)
    const rootClass = "cx" + (loaded ? " ready" : "") + (isOpen ? " open" : "") + (sessionsOpen ? " sheet-open" : "")
    return (
      <div
        class={rootClass}
        role="dialog"
        aria-modal="true"
        aria-label="Console"
        aria-hidden={isOpen ? undefined : "true"}
        mix={[
          ref((node) => {
            panel = node
          }),
          on("click", (event) => {
            const target = event.target
            if (!(target instanceof Element)) return
            if (menuOpen && !target.closest(".cx-plus-wrap")) closeMenu()
            if (sessionMenuId && !target.closest("[data-sess]")) {
              sessionMenuId = ""
              refresh()
            }
            if (popup && !target.closest("[data-pop]")) {
              popup = ""
              refresh()
            }
          }),
        ]}
      >
        {sessionsOpen && !isGuest ? (
          <section class="cx-sheet cx-glass" id="cx-sessions" aria-label="Sessions">
            <div class="cx-sec-head">
              <span>Sessions</span>
            </div>
            {sessionsState === "loading" && !runSessions.length ? placeholder("Loading sessions") : null}
            {sessionsState === "error" ? (
              <p class="cx-side-note">
                Could not load sessions.{" "}
                <button type="button" style={{ textDecoration: "underline" }} mix={on("click", () => { sessionsState = "idle"; void loadRunSessions(true) })}>Retry</button>
              </p>
            ) : null}
            {sessionsState === "ready" && !visibleSessions.length ? <p class="cx-side-note">{search ? "No matching sessions." : "Your runs will appear here."}</p> : null}
            {shownSessions.map((session) =>
              renamingId === session.id ? (
                <input
                  key={session.id}
                  class="cx-rename"
                  type="text"
                  maxLength={120}
                  aria-label="Session name"
                  value={renameValue}
                  mix={[
                    on("input", (event) => {
                      renameValue = event.currentTarget.value
                    }),
                    on("keydown", (event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        void commitRename(session)
                      } else if (event.key === "Escape") {
                        event.stopPropagation()
                        renamingId = ""
                        refresh()
                      }
                    }),
                    on("blur", () => void commitRename(session)),
                    ref((node) => {
                      setTimeout(() => {
                        node.focus()
                        node.select()
                      }, 0)
                    }),
                  ]}
                />
              ) : (
                <div key={session.id} class={sessionMenuId === session.id ? "cx-sess-row open" : "cx-sess-row"} data-sess="">
                  <button
                    class={(selectedSessionId || chatId) === session.id && view === "home" ? "cx-sess selected" : "cx-sess"}
                    type="button"
                    title={sessionName(session)}
                    data-status={session.status}
                    disabled={busy || chatBusy}
                    aria-current={(selectedSessionId || chatId) === session.id ? "true" : undefined}
                    mix={[on("click", () => openRunSession(session)), on("pointerenter", () => void prefetchChat(session))]}
                  >
                    {sessionName(session)}
                  </button>
                  <button
                    class="cx-sess-opt"
                    type="button"
                    aria-label={"Options for " + sessionName(session)}
                    aria-haspopup="menu"
                    aria-expanded={sessionMenuId === session.id ? "true" : "false"}
                    mix={on("click", () => {
                      sessionMenuId = sessionMenuId === session.id ? "" : session.id
                      refresh()
                    })}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="5" cy="12" r="1.7" fill="currentColor" />
                      <circle cx="12" cy="12" r="1.7" fill="currentColor" />
                      <circle cx="19" cy="12" r="1.7" fill="currentColor" />
                    </svg>
                  </button>
                  {sessionMenuId === session.id ? (
                    <div class="cx-pop sess-menu" role="menu">
                      <button class="cx-pop-item" type="button" role="menuitem" mix={on("click", () => startRename(session))}>
                        {ic(ICON.pencil)}
                        Rename
                      </button>
                      <button class="cx-pop-item danger" type="button" role="menuitem" mix={on("click", () => void deleteSession(session))}>
                        {ic(ICON.trash)}
                        Delete
                      </button>
                    </div>
                  ) : null}
                </div>
              ),
            )}
            {!search && visibleSessions.length > SESSIONS_SHOWN ? (
              <button class="cx-sess-more" type="button" mix={on("click", () => { sessionsExpanded = !sessionsExpanded; refresh() })}>
                {sessionsExpanded ? "Show fewer sessions" : "See all sessions"}
              </button>
            ) : null}
          </section>
        ) : null}
        <div class="cx-scrim" mix={on("click", () => { sessionsOpen = false; refresh() })} />
        <aside class="cx-dock-bar" aria-label="Workspace">
          <nav class="cx-dock cx-glass" aria-label="Primary" style={{ "--cx-dock-at": String(dockIndex()) }}>
            {dockIndex() < 0 ? null : <span class="cx-dock-thumb" data-flow={dockFlow(dockIndex())} aria-hidden="true" />}
            <a class="cx-dock-item" href="/" aria-label="Back to the site" title="Back to the site" mix={on("click", (event) => { event.preventDefault(); close() })}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M2.5 5h19L12 20.5z" fill="currentColor" />
              </svg>
            </a>
            <button class="cx-dock-item" type="button" aria-label="New session" title="New session" disabled={busy || chatBusy || uploading > 0} mix={on("click", startNewSession)}>
              {ic(ICON.plus)}
            </button>
            {isGuest ? (
              <>
                <a class="cx-dock-text" href="/signup">Create a free account</a>
                <a class="cx-dock-text" href="/login">Log in</a>
              </>
            ) : (
              <>
              <button class="cx-dock-item" type="button" aria-label="Search workspace" title="Search workspace" aria-current={!sessionsOpen && view === "workspace-search" ? "page" : undefined} mix={on("click", () => goView("workspace-search"))}>
                {ic(ICON.search)}
              </button>
              <button class="cx-dock-item" type="button" aria-label="Automations" title="Automations" aria-current={!sessionsOpen && view === "automations" ? "page" : undefined} mix={on("click", () => goView("automations"))}>
                {ic(ICON.repeat)}
                {schedules.length ? <span class="cx-dock-n">{schedules.length}</span> : null}
              </button>
              <button class="cx-dock-item" type="button" aria-label="Artifacts" title="Artifacts" aria-current={!sessionsOpen && view === "artifacts" ? "page" : undefined} mix={on("click", () => goView("artifacts"))}>
                {ic(ICON.shapes)}
              </button>
              <button class="cx-dock-item" type="button" aria-label="Connectors" title="Connectors" aria-current={!sessionsOpen && view === "plugins" ? "page" : undefined} mix={on("click", () => goView("plugins"))}>
                {ic(ICON.plug)}
              </button>
              <button class="cx-dock-item" type="button" aria-label="Sessions" title="Sessions" aria-expanded={sessionsOpen ? "true" : "false"} aria-controls="cx-sessions" mix={on("click", toggleSessions)}>
                {ic(ICON.history)}
              </button>
              <a class="cx-dock-item" href="/settings" aria-label={"Settings for " + (userName || "your account")} title={userName || "Account"}>
                <span class="cx-avatar" aria-hidden="true">{initial()}</span>
              </a>
              </>
            )}
          </nav>
        </aside>

        <div class="cx-main">
          {storageCard()}
          <header class="cx-top">
            <span class="cx-top-spacer" />
            {isGuest ? (
              <>
                <a class="cx-toplink" href="/login">Log in</a>
                <a class="cx-top-cta" href="/signup">Sign up</a>
              </>
            ) : null}
            {isGuest ? null : (
              <div data-pop="" style={{ position: "relative" }}>
                <button class="cx-usage" type="button" aria-haspopup="true" aria-expanded={popup === "usage" ? "true" : "false"} title="Usage" mix={on("click", () => togglePopup("usage"))}>
                  Usage
                </button>
              </div>
            )}
            <div data-pop="" style={{ position: "relative" }}>
              <button class="cx-ib" type="button" aria-label="Menu" aria-haspopup="true" aria-expanded={popup === "menu" ? "true" : "false"} mix={on("click", () => togglePopup("menu"))}>
                {ic(ICON.menu)}
              </button>
              {popup === "menu" ? (
                <div class="cx-pop top-right" data-pop="" role="menu">
                  {isGuest ? (
                    <>
                      <a href="/signup" role="menuitem">Create a free account</a>
                      <a href="/login" role="menuitem">Log in</a>
                    </>
                  ) : (
                    <>
                      <button class="cx-pop-item" type="button" role="menuitem" mix={on("click", () => { choiceOpen = true; popup = ""; refresh() })}>Cookie choice</button>
                      <a href="/settings" role="menuitem">Settings</a>
                      <a href="/settings?apps=1" role="menuitem">Manage connectors</a>
                      <a href="/plan" role="menuitem">Plans</a>
                    </>
                  )}
                  <hr />
                  <a href="/docs" role="menuitem">Docs</a>
                  <a href="/about" role="menuitem">About</a>
                  <a href="/announcements" role="menuitem">Announcements</a>
                  <a href="/privacy" role="menuitem">Privacy</a>
                  <a href="/terms" role="menuitem">Terms</a>
                </div>
              ) : null}
            </div>
            {popup === "usage" ? (
              <div class="cx-pop top-right" data-pop="" role="dialog" aria-label="Usage">
                <h4>AI credits</h4>
                <p class="cx-pop-note">Spending counts toward both the weekly and monthly limit.</p>
                {credits ? (
                  <>
                    <div class="cx-pop-row"><span>This week</span><b>{centsMoney(credits.weekCents)} left</b></div>
                    <div class="cx-pop-row"><span>This month</span><b>{centsMoney(credits.monthCents)} left</b></div>
                    <div class="cx-pop-row"><span>Weekly grant</span><span>{centsMoney(credits.weeklyGrantCents)}</span></div>
                    <div class="cx-pop-row"><span>Monthly grant</span><span>{centsMoney(credits.monthlyGrantCents)}</span></div>
                    {credits.debits.length ? (
                      <>
                        <hr />
                        <h4>Recent</h4>
                        {credits.debits.slice(0, 6).map((d) => (
                          <div class="cx-pop-row" key={String(d.created_at) + d.reason}>
                            <span>{DEBIT_LABELS[d.reason] ?? d.reason}</span>
                            <span>−{centsMoney(-d.delta_cents)} · {stamp(typeof d.created_at === "string" ? Date.parse(d.created_at) : d.created_at.getTime())}</span>
                          </div>
                        ))}
                      </>
                    ) : null}
                  </>
                ) : (
                  <p>Loading balances…</p>
                )}
                <hr />
                <a href="/plan" role="menuitem">Plans &amp; more compute</a>
              </div>
            ) : null}
          </header>
          <div class="cx-body">
            {view === "workspace-search" ? workspaceSearchView() : view === "automations" ? automationsView() : view === "artifacts" ? artifactsView() : view === "plugins" ? pluginsView() : homeView() /* new views branch in here */}
          </div>
        </div>
        {artPreview ? (
          <div class="cx-modal" role="dialog" aria-modal="true" aria-label={artPreview.name} mix={on("click", (event) => { if (event.target === event.currentTarget) { closeArtifact(); refresh() } })}>
            <div class="cx-artview">
              <header>
                <b title={artPreview.name}>{artPreview.name}</b>
                <span>
                  <a class="cx-btn-dark" href={artPreview.href} download={artPreview.name}>Download</a>
                  <button class="cx-ib" type="button" aria-label="Close" mix={on("click", () => { closeArtifact(); refresh() })}>{ic(ICON.x)}</button>
                </span>
              </header>
              {artPreview.loading ? <p class="cx-artview-loading">Loading…</p> : artPreview.error ? <p role="alert">{artPreview.error} <button class="cx-btn-line" type="button" mix={on("click", () => { if (artPreview) openArtifact(artPreview) })}>Retry</button></p> : (
                <pre>{artPreview.text.length > ART_PREVIEW_CAP
                  ? artPreview.text.slice(0, ART_PREVIEW_CAP) + `\n\n… preview truncated — use Download for the full file (${artPreview.text.length.toLocaleString()} characters)`
                  : artPreview.text}</pre>
              )}
            </div>
          </div>
        ) : null}
      </div>
    )
  }
})
