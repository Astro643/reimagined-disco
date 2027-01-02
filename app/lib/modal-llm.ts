// Client for the self-hosted agent model on Modal (behind
// llama-server's OpenAI-compatible /v1/chat/completions). This is the only
// agent backend: a cold start, timeout, or malformed response fails the
// call — callers must handle the error, there is no second provider.
//
// MODAL_LLM_URL        — the agent model
// MODAL_LLM_TEMPERATURE — sampling temperature (default 0.7)
// MODAL_LLM_MAX_TOKENS  — completion cap (default 2048; thinking models need ~8192)
// MODAL_LLM_API_KEY   — sent as Authorization: Bearer when set (required when
//                       the endpoint is publicly exposed, e.g. Tailscale Funnel)
// MODAL_LLM_JSON_MODE  — "off" disables response_format json_object (escape
//                        hatch for llama-server builds that reject it)
//
// Two output contracts share this endpoint:
//  - modalGenerateJson: planner/critic/subagent calls that still want a bare
//    JSON object (response_format json_object).
//  - modalGenerateAgentTurn: the SFT'd turn loop, which answers in the trained
//    tag format — <think>…</think> then either <tool_call>{"name","arguments"}</tool_call>
//    or, with no tool_call, the final answer text. Tool results arrive as
//    <tool_response>…</tool_response> inside user turns.

const endpoint = () =>
  (process.env.MODAL_LLM_URL ?? "http://localhost:8080/v1/chat/completions").replace(/\/+$/, "")
const timeoutMs = () => Number(process.env.MODAL_LLM_TIMEOUT_MS ?? 900_000)
const maxTokens = () => Number(process.env.MODAL_LLM_MAX_TOKENS ?? 8192)
const temperature = () => Number(process.env.MODAL_LLM_TEMPERATURE ?? 0.6)
const apiKey = () => process.env.MODAL_LLM_API_KEY ?? ""
const jsonMode = () => process.env.MODAL_LLM_JSON_MODE !== "off"

export function modalLlmEnabled() {
  return !!endpoint()
}

// Which backend served model calls — recorded on trajectory logs so runs can
// be filtered by provider when harvesting fine-tuning data.
export function llmBackend() {
  return "modal"
}

interface ChatMessage {
  role: "system" | "user" | "assistant"
  content: string
}

async function postChat(messages: ChatMessage[], wantJson: boolean, stop?: string[]): Promise<string> {
  const res = await fetch(endpoint(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey() ? { Authorization: `Bearer ${apiKey()}` } : {}),
    },
    body: JSON.stringify({
      messages,
      temperature: temperature(),
      max_tokens: maxTokens(),
      ...(stop?.length ? { stop } : {}),
      ...(wantJson && jsonMode() ? { response_format: { type: "json_object" } } : {}),
    }),
    signal: AbortSignal.timeout(timeoutMs()),
  })
  if (!res.ok) {
    throw new Error(`Modal LLM ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`)
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[]
  }
  const text = data.choices?.[0]?.message?.content?.trim() ?? ""
  if (!text) throw new Error("Modal LLM returned an empty response")
  return text
}

export async function modalGenerateJson<T>(prompt: string, system: string): Promise<T> {
  const text = await postChat(
    [
      { role: "system", content: system },
      { role: "user", content: prompt },
    ],
    true,
  )
  // llama-server can wrap JSON in markdown fences despite the prompt.
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)
  return JSON.parse((fenced ? fenced[1] : text).trim()) as unknown as T
}

export interface AgentChatTurn {
  role: "user" | "assistant"
  content: string
}

// Raw tagged-text completion for the agent turn loop. No response_format —
// the model emits <think>/<tool_call> markup, not a JSON object. Only
// <|im_end|> stops generation: a turn may legitimately hold several
// <tool_call> blocks (a parallel read burst), so </tool_call> must NOT halt
// output. Servers that consume a matched stop string still return complete
// blocks because generation runs to the ChatML turn end.
export async function modalGenerateAgentTurn(
  system: string,
  messages: AgentChatTurn[],
): Promise<string> {
  return postChat([{ role: "system", content: system }, ...messages], false, ["<|im_end|>"])
}

export interface AgentTagCall {
  name: string
  arguments: Record<string, unknown>
}

const THINK_RE = /<think>([\s\S]*?)<\/think>/g
// The closing tag is optional: when "</tool_call>" is a stop sequence the
// server may strip it, leaving the JSON running to end-of-text.
const TOOL_CALL_RE = /<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/g
const STRAY_TAG_RE = /<\/?(?:think|tool_call|tool_response)>/g

// Parses one assistant reply in the trained format. Returns null when a
// <tool_call> block is not valid {"name","arguments"} JSON or the reply is
// empty — callers resample. With no tool_call the stripped text is the final
// answer; with calls, `answer` is whatever prose surrounded them (ignored).
// `think` is returned for logging/debugging only — it never reaches the user.
export function parseAgentTags(text: string): { calls: AgentTagCall[]; answer: string; think: string } | null {
  const thinkParts: string[] = []
  THINK_RE.lastIndex = 0
  let thinkMatch: RegExpExecArray | null
  while ((thinkMatch = THINK_RE.exec(text))) thinkParts.push(thinkMatch[1].trim())

  const calls: AgentTagCall[] = []
  TOOL_CALL_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOOL_CALL_RE.exec(text))) {
    let obj: unknown
    try {
      obj = JSON.parse(match[1].trim())
    } catch {
      return null
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null
    const { name, arguments: args } = obj as { name?: unknown; arguments?: unknown }
    if (
      typeof name !== "string" ||
      !name.trim() ||
      !args ||
      typeof args !== "object" ||
      Array.isArray(args)
    ) {
      return null
    }
    calls.push({ name: name.trim(), arguments: args as Record<string, unknown> })
  }
  const answer = text
    .replace(THINK_RE, "")
    .replace(TOOL_CALL_RE, "")
    .replace(STRAY_TAG_RE, "")
    .trim()
  if (!calls.length && !answer) return null
  return { calls, answer, think: thinkParts.join("\n").trim() }
}
