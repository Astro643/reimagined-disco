// On-device dictation through the shared LiteRT-LM engine (LFM3-Audio-2B — the same bundle the
// chat and device agent use, see lfm3.ts). The mic recording goes in as an `audio` message part
// and the reply text is the transcript. Fail-open like lfm3.ts: null means "use the fallback".

import { deviceModelCached, ensureLfm3, stripThinking } from "./lfm3.ts"

// The audio encoder always reads a full 30 s window; cap recordings there.
const MAX_RECORD_SECONDS = 29
const TARGET_RATE = 16000

// The model card's measured transcription prompt — do not paraphrase.
const ASR_SYSTEM = "Perform ASR in English."

export function voicePossiblySupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  )
}

/** True when the on-device bundle is cached — dictation can run without any download. */
export function voiceModelReady(): Promise<boolean> {
  return voicePossiblySupported() ? deviceModelCached() : Promise.resolve(false)
}

export interface VoiceRecording {
  /** Ends capture and resolves the 16 kHz mono WAV blob, or null when nothing was captured. */
  stop(): Promise<Blob | null>
}

/**
 * Starts microphone capture. The caller ends it with `stop()`, which resolves the recording as
 * a 16 kHz mono 16-bit PCM WAV blob. Uses ScriptProcessorNode (no worklet bundling in this asset
 * setup); samples are re-rendered through OfflineAudioContext for the rate conversion.
 */
export async function startVoiceRecording(maxSeconds = MAX_RECORD_SECONDS): Promise<VoiceRecording | null> {
  if (!voicePossiblySupported()) return null
  let stream: MediaStream
  let context: AudioContext
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    context = new AudioContext()
  } catch {
    return null
  }

  const source = context.createMediaStreamSource(stream)
  const processor = context.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  let frames = 0
  const cap = Math.floor(context.sampleRate * maxSeconds)
  processor.onaudioprocess = (event) => {
    if (frames >= cap) return
    const data = event.inputBuffer.getChannelData(0)
    chunks.push(new Float32Array(data))
    frames += data.length
  }
  source.connect(processor)
  processor.connect(context.destination)

  let stopped = false
  return {
    async stop() {
      if (stopped) return null
      stopped = true
      processor.disconnect()
      source.disconnect()
      for (const track of stream.getTracks()) track.stop()
      await context.close().catch(() => {})
      const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
      if (!total) return null
      const merged = new Float32Array(total)
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.length
      }
      return renderWav(merged, context.sampleRate)
    },
  }
}

async function renderWav(samples: Float32Array, sourceRate: number): Promise<Blob | null> {
  const offline = new OfflineAudioContext(1, samples.length, TARGET_RATE)
  const buffer = offline.createBuffer(1, samples.length, sourceRate)
  buffer.getChannelData(0).set(samples)
  const node = offline.createBufferSource()
  node.buffer = buffer
  node.connect(offline.destination)
  node.start()
  const rendered = await offline.startRendering()
  return encodeWav(rendered.getChannelData(0))
}

function encodeWav(pcm: Float32Array): Blob {
  const dataLength = pcm.length * 2
  const buffer = new ArrayBuffer(44 + dataLength)
  const view = new DataView(buffer)
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  write(0, "RIFF")
  view.setUint32(4, 36 + dataLength, true)
  write(8, "WAVE")
  write(12, "fmt ")
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, TARGET_RATE, true)
  view.setUint32(28, TARGET_RATE * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  write(36, "data")
  view.setUint32(40, dataLength, true)
  let offset = 44
  for (let i = 0; i < pcm.length; i++) {
    const sample = Math.max(-1, Math.min(1, pcm[i]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }
  return new Blob([buffer], { type: "audio/wav" })
}

/**
 * Transcribes a WAV blob on the shared engine. Resolves the transcript text, or null when the
 * engine or model isn't usable — callers then fall back to SpeechRecognition.
 */
export async function transcribeVoice(wav: Blob): Promise<string | null> {
  const engine = await ensureLfm3()
  if (!engine) return null
  try {
    // A fresh conversation per clip: the 2K context can't hold history anyway.
    const conversation = await engine.createConversation({
      preface: { messages: [{ role: "system", content: ASR_SYSTEM }] },
    })
    const response = await conversation.sendMessage({
      role: "user",
      content: [{ type: "audio", data: wav }],
    })
    const content = response.content
    const raw = typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.map((part) => (typeof part === "object" && part && "text" in part ? String(part.text) : "")).join("")
        : ""
    const transcript = stripThinking(raw).trim()
    return transcript || null
  } catch (error) {
    console.warn("[voice] transcription failed:", error)
    return null
  }
}
