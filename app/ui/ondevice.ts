// On-device model downloads for the browser (LiteRT-LM, WebGPU). The provisioning screen calls
// prefetchLfm3() so the weights are in the browser cache before the Console ever needs them;
// Engine.create() with the same model URI then loads straight from that cache. Only Chromium
// caches multi-GB models (Storage Buckets), so elsewhere this resolves false and the app simply
// keeps using the cloud model until on-device inference is wired up.

export const LFM3_MODEL =
  "hf://litert-community/LFM3-1.7B-LiteRT@main/LFM3-1.7B_mixed_int4_gpu_ekv2048.litertlm"

export interface ModelDownloadProgress {
  loadedBytes: number
  totalBytes: number
}

/** Downloads and caches the LFM3-1.7B LiteRT build. Resolves false when unsupported or failed — never throws. */
export async function prefetchLfm3(
  onProgress: (progress: ModelDownloadProgress) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    const { getDefaultModelCache, prefetchModel } = await import("@litert-lm/core/model-cache")
    if (!getDefaultModelCache()) return false
    await prefetchModel(LFM3_MODEL, {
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
