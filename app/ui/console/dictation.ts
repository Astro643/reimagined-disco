// Dictation feature: on-device LFM3-Audio transcription when its model is cached, otherwise the
// browser's SpeechRecognition. The first voice click also kicks off the ~1.5 GB audio-model
// download in the background, so later clicks switch to the on-device path by themselves.
// Extracted from console.tsx; state lives here, UI updates go through refresh().

import { prefetchVoiceModel, startVoiceRecording, transcribeVoice, voiceModelReady, voicePossiblySupported, type VoiceRecording } from "../voice.ts"

export function speechSupported(): boolean {
  if (typeof window === "undefined") return false
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition)
}

/** The mic button shows when either path could work: browser recognition or on-device audio. */
export function micSupported(): boolean {
  return speechSupported() || voicePossiblySupported()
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
  // "browser" = SpeechRecognition, "device" = recording for on-device transcription.
  let mode: "off" | "browser" | "device" = "off"
  let recognition: { stop: () => void } | undefined
  let recording: VoiceRecording | undefined
  let prefetchNoted = false

  const appendTranscript = (spoken: string) => {
    const base = getDraft().trim()
    if (spoken) setDraft(((base ? base + " " : "") + spoken).slice(0, 2000))
  }

  const startBrowser = () => {
    const w = window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!Ctor) return false
    const r = new Ctor()
    recognition = r
    r.lang = navigator.language || "en-US"
    r.interimResults = false
    r.continuous = false
    r.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      const spoken = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim()
      appendTranscript(spoken)
    }
    r.onerror = () => say("Voice input is not available right now.", true)
    r.onend = () => {
      if (mode === "browser") mode = "off"
      if (!signal.aborted) refresh()
    }
    try {
      r.start()
      mode = "browser"
      return true
    } catch {
      mode = "off"
      return false
    }
  }

  const startDevice = async () => {
    const rec = await startVoiceRecording()
    if (signal.aborted) {
      void rec?.stop()
      return
    }
    if (!rec) {
      say("Microphone access is needed for voice input.", true)
      refresh()
      return
    }
    recording = rec
    mode = "device"
    refresh()
  }

  const stopDevice = async () => {
    const rec = recording
    recording = undefined
    mode = "off"
    refresh()
    const wav = await rec?.stop()
    if (signal.aborted) return
    if (!wav) {
      refresh()
      return
    }
    say("Transcribing on this device…")
    refresh()
    const transcript = await transcribeVoice(wav)
    if (signal.aborted) return
    if (transcript) appendTranscript(transcript)
    else say("Voice input is not available right now.", true)
    refresh()
  }

  const toggleDictation = () => {
    if (typeof window === "undefined" || signal.aborted) return
    if (mode === "device") {
      void stopDevice()
      return
    }
    if (mode === "browser") {
      recognition?.stop()
      return
    }
    void (async () => {
      // On-device first once its bundle is cached; otherwise the browser engine while the
      // model downloads in the background for next time.
      if (await voiceModelReady()) {
        await startDevice()
        return
      }
      prefetchVoiceModel()
      if (!prefetchNoted) {
        prefetchNoted = true
        say("Downloading the voice model in the background — dictation stays on the browser engine until it's ready.")
      }
      if (!startBrowser() && !voicePossiblySupported()) {
        say("Voice input is not available in this browser.", true)
      }
      refresh()
    })()
  }

  signal.addEventListener(
    "abort",
    () => {
      recognition?.stop()
      void recording?.stop()
    },
    { once: true },
  )

  return { toggleDictation, isListening: () => mode !== "off", isRecording: () => mode === "device" }
}
