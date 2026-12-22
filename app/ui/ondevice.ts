// On-device model downloads for the browser (LiteRT-LM, WebGPU). The provisioning screen calls
// prefetchLfm3() so the weights are in the browser cache before the Console ever needs them;
// Engine.create() with the same model URI then loads straight from that cache. Only Chromium
// caches multi-GB models (Storage Buckets), so elsewhere this resolves false and the app simply
// keeps using the cloud model until on-device inference is wired up.
//
// LFM3-Audio-2B is the single on-device model: it chats (same job as the old LFM3-1.7B),
// transcribes mic audio, and drives the device agent loop — so provisioning downloads it once
// and every on-device feature shares the engine. There is no separate coding model: LiteCoder
// has no LiteRT conversion yet, so coding tasks ride the same model until one exists.

export const LFM3_MODEL =
  "hf://litert-community/LFM3-Audio-2B-LiteRT@main/lfm3-audio-2b_int4_b128_c2048_h30.litertlm"

export interface ModelDownloadProgress {
  loadedBytes: number
  totalBytes: number
}

/** True when a model whose hf repo/path/url contains `match` is already in the LiteRT-LM cache. */
export async function ondeviceModelCached(match: string): Promise<boolean> {
  try {
    const { getDefaultModelCache } = await import("@litert-lm/core/model-cache")
    const cache = getDefaultModelCache()
    if (!cache?.list) return false
    const entries = await cache.list()
    const needle = match.toLowerCase()
    return entries.some((entry) =>
      [entry.hfRepo, entry.hfPath, entry.url, entry.key]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(needle)),
    )
  } catch {
    return false
  }
}

async function prefetch(model: string, onProgress: (progress: ModelDownloadProgress) => void, signal?: AbortSignal): Promise<boolean> {
  try {
    const { getDefaultModelCache, prefetchModel } = await import("@litert-lm/core/model-cache")
    if (!getDefaultModelCache()) return false
    await prefetchModel(model, {
      signal,
      onProgress: (progress) => {
        if (progress.totalBytes) {
          onProgress({ loadedBytes: progress.loadedBytes, totalBytes: progress.totalBytes })
        }
      },
    })
    return true
  } catch (error) {
    if (!signal?.aborted) console.warn("[ondevice] model prefetch failed:", error)
    return false
  }
}

/** Downloads and caches the on-device chat+voice model. Resolves false when unsupported or failed — never throws. */
export function prefetchLfm3(
  onProgress: (progress: ModelDownloadProgress) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  return prefetch(LFM3_MODEL, onProgress, signal)
}
