// Run failure diagnosis: turns whatever the runner threw into a structured kind plus a
// message a person can act on. The kind is stored on the run row (result.diagnosis) so
// support can answer "why did it fail" without reading Render logs; the message is what
// the Console shows. Pure and import-free so it stays cheap to unit test.

export type FailureKind =
  | "credits"
  | "not_connected"
  | "timeout"
  | "rate_limited"
  | "sandbox"
  | "unknown"

export interface FailureDiagnosis {
  kind: FailureKind
  // What the person sees as the run's error.
  message: string
  // The original error text, kept for support (the run row already stores `error` as the
  // friendly message, so the raw cause would otherwise be lost).
  detail?: string
}

const RULES: { kind: FailureKind; test: RegExp; message: string }[] = [
  {
    kind: "credits",
    test: /credit|insufficient|quota exceeded|out of (compute|budget)/i,
    message: "This run ran out of AI credits. Check Usage for your balance and when it refills.",
  },
  {
    kind: "not_connected",
    test: /not connected|no apps are connected/i,
    message: "A connected app was needed but is not linked. Connect it in Settings → Connectors, then try again.",
  },
  {
    kind: "timeout",
    test: /timed?\s?out|timeout|abort/i,
    message: "The run took too long and was stopped. Try a smaller request.",
  },
  {
    kind: "rate_limited",
    test: /rate.?limit|\b429\b|too many requests/i,
    message: "A service rate limit was hit. Wait a moment and try again.",
  },
  {
    kind: "sandbox",
    test: /sandbox|modal|box\b/i,
    message: "The run's workspace had a problem. Try again — if it keeps happening, the sandbox provider may be degraded.",
  },
]

export function diagnoseRunFailure(error: unknown): FailureDiagnosis {
  const raw = error instanceof Error ? error.message : String(error ?? "")
  for (const rule of RULES) {
    if (rule.test.test(raw)) return { kind: rule.kind, message: rule.message, detail: raw.slice(0, 500) }
  }
  return { kind: "unknown", message: raw || "Something went wrong.", detail: raw ? raw.slice(0, 500) : undefined }
}
