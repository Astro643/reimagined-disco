// LiteCoder-Terminal-4b escalation stub.
//
// PLAN: LiteCoder is the heavy escalation model — it only downloads when LFM3 proves a task
// is beyond it (delegate turn, step-limit exhaustion, repeated tool failures on a coding task).
// It will ship as a LiteRT .litertlm in ranged packs fetched urgently on trigger, NOT trickled
// in the background. There is no LiteRT conversion of LiteCoder-Terminal-4b-sft yet, so this
// module only RECORDS the escalation request; the actual pack fetch lands with the conversion.
//
// When the conversion exists: fill LITECODER_PACKS with ordered ranged-pack URLs and implement
// fetchPack(i) with HTTP Range requests + Cache API storage, resumable across sessions.

const LITECODER_PACKS: string[] = [
  // TODO: "https://…/LiteCoder-Terminal-4b-int4-pack-0.litertlm", … pack-1, pack-2 …
]

const REQUEST_KEY = "litecoder_escalation_v1"

export type LiteCoderTrigger = "delegate" | "step_limit" | "tool_failures" | "manual"

/**
 * Records that a task needed the coding model. Idempotent per browser — the first trigger wins
 * and later ones are ignored until the packs actually finish (TODO: clear the flag then).
 * Returns true when this call recorded a new escalation.
 */
export function requestLiteCoder(reason: LiteCoderTrigger, detail?: string): boolean {
  try {
    if (localStorage.getItem(REQUEST_KEY)) return false
    localStorage.setItem(REQUEST_KEY, JSON.stringify({ reason, detail: detail?.slice(0, 300), at: Date.now() }))
  } catch {
    // Private mode / storage full — still log below.
  }
  // TODO(litert): start urgent ranged-pack download of LITECODER_PACKS here.
  console.info(`[litecoder] escalation requested (${reason})${detail ? `: ${detail.slice(0, 120)}` : ""} — pack download not wired yet`)
  return true
}

/** Whether an escalation has already been requested on this device. */
export function liteCoderRequested(): boolean {
  try {
    return localStorage.getItem(REQUEST_KEY) !== null
  } catch {
    return false
  }
}
