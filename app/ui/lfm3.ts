// On-device chat through LiteRT-LM (LFM3-1.7B, WebGPU). The model is prefetched into the
// browser cache by /provision (see ondevice.ts); this module only ever loads it from that
// cache — if it isn't there, or WebGPU/the engine fails, callers fall back to the cloud chat
// endpoint. Everything here resolves null instead of throwing so the Console can degrade
// silently.
//
// Inference runs on the main thread: Remix's asset server has no worker bundling, and engine
// init is a one-time cost while generation itself is async on the GPU. Revisit if init jank
// shows up in practice.

import { Engine, loadLiteRtLm } from "@litert-lm/core"
import type { Conversation } from "@litert-lm/core"

import { LFM3_MODEL } from "./ondevice.ts"

type LfmEngine = Awaited<ReturnType<typeof Engine.create>>

const WASM_PATH = "/litert-wasm/"
// The GPU build's KV cache is 2,048 tokens; don't ask for more context than it has.
const MAX_TOKENS = 2048

const SYSTEM_PROMPT = `You are Controller, a concise AI assistant living in the Controller Console. You answer questions about the product and help the user phrase requests for the agent. Be direct and helpful — a few sentences, no filler. You cannot run tasks yourself in this chat; when the user asks for an action, say the agent can do it and suggest wording.`

let enginePromise: Promise<LfmEngine | null> | null = null
const conversations = new Map<string, Promise<Conversation | null>>()

/** True when the browser could plausibly run the model (WebGPU present). Cache state is checked in ensureLfm3. */
export function lfm3PossiblySupported(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator
}

async function modelIsCached(): Promise<boolean> {
  try {
    const { getDefaultModelCache } = await import("@litert-lm/core/model-cache")
    const cache = getDefaultModelCache()
    if (!cache?.list) return false
    const entries = await cache.list()
    return entries.some((entry) => (entry.hfPath ?? "").includes("LFM3-1.7B"))
  } catch {
    return false
  }
}

/** Loads WASM + engine once. Resolves null on any failure (no WebGPU, model not cached, engine error). */
export function ensureLfm3(): Promise<LfmEngine | null> {
  if (!lfm3PossiblySupported()) return Promise.resolve(null)
  enginePromise ??= (async () => {
    if (!(await modelIsCached())) return null
    await loadLiteRtLm(WASM_PATH)
    return await Engine.create({ model: LFM3_MODEL, maxNumTokens: MAX_TOKENS })
  })().catch((error) => {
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
      return engine.createConversation({
        preface: { messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages] },
      })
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
    const response = await conversation.sendMessage(text)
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
