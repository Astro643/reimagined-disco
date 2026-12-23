// On-device chat through LiteRT-LM (LFM3-Audio-2B, WebGPU). The model is prefetched into the
// browser cache by /provision (see ondevice.ts); this module only ever loads it from that
// cache — if it isn't there, or WebGPU/the engine fails, callers fall back to the cloud chat
// endpoint. Everything here resolves null instead of throwing so the Console can degrade
// silently. The same engine also serves on-device dictation (voice.ts): audioBackend is enabled
// so `audio` message parts are accepted, and text-only turns are unaffected.
//
// Inference runs on the main thread: Remix's asset server has no worker bundling, and engine
// init is a one-time cost while generation itself is async on the GPU. Revisit if init jank
// shows up in practice.

import { Backend, Engine, loadLiteRtLm } from "@litert-lm/core"
import type { Conversation } from "@litert-lm/core"

import { LFM3_MODEL, ondeviceModelCached } from "./ondevice.ts"

// LiteRT's WASM build console.warns once per streamed weight tensor during
// engine load (hundreds of "maybe_bind_data: External weight not found"
// lines). They're informational noise — drop just those, keep real warnings.
const _consoleWarn = console.warn
console.warn = (...args: unknown[]) => {
  if (typeof args[0] === "string" && args[0].includes("maybe_bind_data")) return
  _consoleWarn(...args)
}

type LfmEngine = Awaited<ReturnType<typeof Engine.create>>

// WASM binaries come from jsDelivr — the package's own DEFAULT_WASM_PATH.
// Self-hosting 25-38MB .wasm files 502s on Render's proxy.
const WASM_PATH = "https://cdn.jsdelivr.net/npm/@litert-lm/core@0.21.0/wasm"
// The GPU build's KV cache is 2,048 tokens; don't ask for more context than it has.
const MAX_TOKENS = 2048

const SYSTEM_PROMPT = `You are Controller, a concise AI assistant living in the Controller Console. You answer questions about the product and help the user phrase requests for the agent. Be direct and helpful — a few sentences, no filler. You cannot run tasks yourself in this chat; when the user asks for an action, say the agent can do it and suggest wording.`

let enginePromise: Promise<LfmEngine | null> | null = null
let noGpuWarned = false
const conversations = new Map<string, Promise<Conversation | null>>()

/** True when the browser could plausibly run the model (WebGPU present). Cache state is checked in ensureLfm3. */
export function lfm3PossiblySupported(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator
}

/** True when the on-device bundle is in the model cache (no engine load — cheap enough for UI checks). */
export function deviceModelCached(): Promise<boolean> {
  return ondeviceModelCached("LFM3-Audio-2B")
}

/** Loads WASM + engine once. Resolves null on any failure (no WebGPU, model not cached, engine error). */
export function ensureLfm3(): Promise<LfmEngine | null> {
  if (!lfm3PossiblySupported()) {
    if (!noGpuWarned) {
      noGpuWarned = true
      console.warn("[lfm3] WebGPU unavailable — on-device inference disabled")
    }
    return Promise.resolve(null)
  }
  enginePromise ??= (async () => {
    console.warn("[lfm3] model cached — creating engine (first load is slow)...")
    if (!(await deviceModelCached())) {
      console.warn("[lfm3] LFM3 bundle not found in LiteRT model cache — " +
        "on-device disabled (run /provision download first)")
      return null
    }
    console.warn("[lfm3] cache confirmed — loading WASM...")
    await loadLiteRtLm(WASM_PATH)
    console.warn("[lfm3] WASM loaded — creating GPU engine...")
    const base = { model: LFM3_MODEL, maxNumTokens: MAX_TOKENS }
    try {
      // audioBackend enables `audio` message parts for dictation; text turns are unaffected.
      return await Engine.create({ ...base, audioBackend: Backend.GPU })
    } catch (gpuErr) {
      console.warn("[lfm3] GPU engine failed, retrying CPU:", gpuErr)
      return await Engine.create({ ...base, audioBackend: Backend.CPU })
    }
  })().then((engine) => {
    console.warn(engine ? "[lfm3] engine ready" : "[lfm3] engine unavailable")
    return engine
  }).catch((error) => {
    console.warn("[lfm3] engine failed:", error)
    enginePromise = null
    return null
  })
  return enginePromise
}

export function stripThinking(text: string): string {
  // LFM3 thinks in a <think> block before answering; drop it (and an unclosed block).
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim()
}

/**
 * One chat turn on-device. `key` scopes the conversation (one per Console chat); `history` seeds
 * a fresh conversation so a reload doesn't lose context. Resolves null to mean "use the cloud".
 */
export async function deviceChat(
  key: string,
  text: string,
  history: { role: string; text: string }[],
): Promise<string | null> {
  const engine = await ensureLfm3()
  if (!engine) return null

  let pending = conversations.get(key)
  if (!pending) {
    pending = (async () => {
      const messages = history.slice(-8).map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.text,
      }))
      console.warn("[lfm3] creating conversation...")
      const conv = await engine.createConversation({
        preface: { messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages] },
      })
      console.warn("[lfm3] conversation ready")
      return conv
    })().catch((error) => {
      console.warn("[lfm3] conversation failed:", error)
      conversations.delete(key)
      return null
    })
    conversations.set(key, pending)
  }
  const conversation = await pending
  if (!conversation) return null

  try {
    console.warn("[lfm3] generating...")
    const t0 = performance.now()
    const response = await conversation.sendMessage(text)
    console.warn(`[lfm3] generated in ${((performance.now() - t0) / 1000).toFixed(1)}s`)
    const content = response.content
    const raw = typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.map((part) => (typeof part === "object" && part && "text" in part ? String(part.text) : "")).join("")
        : ""
    const reply = stripThinking(raw)
    return reply || null
  } catch (error) {
    console.warn("[lfm3] turn failed:", error)
    conversations.delete(key)
    return null
  }
}
