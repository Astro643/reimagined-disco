// Dictation feature: browser SpeechRecognition wired to the composer draft.
// Extracted from console.tsx; the recognition object and listening flag live here.

export function speechSupported(): boolean {
  if (typeof window === "undefined") return false
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition)
}

interface DictationDeps {
  signal: AbortSignal
  getDraft: () => string
  setDraft: (value: string) => void
  say: (message?: string, isError?: boolean) => void
  refresh: () => void
}

export function createDictation(deps: DictationDeps) {
  const { signal, getDraft, setDraft, say, refresh } = deps
  let listening = false
  let recognition: { stop: () => void } | undefined

  const toggleDictation = () => {
    if (typeof window === "undefined") return
    const w = window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!Ctor) return
    if (listening) {
      recognition?.stop()
      return
    }
    const r = new Ctor()
    recognition = r
    const base = getDraft().trim()
    r.lang = navigator.language || "en-US"
    r.interimResults = false
    r.continuous = false
    r.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      const spoken = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim()
      if (spoken) setDraft(((base ? base + " " : "") + spoken).slice(0, 2000))
    }
    r.onerror = () => say("Voice input is not available right now.", true)
    r.onend = () => {
      listening = false
      if (!signal.aborted) refresh()
    }
    try {
      r.start()
      listening = true
    } catch {
      listening = false
    }
    refresh()
  }

  return { toggleDictation, isListening: () => listening }
}
