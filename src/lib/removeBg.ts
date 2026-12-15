import type { BackendLabel, ProgressInfo } from "@/types/studio";

/**
 * Client-only wrapper around `@imgly/background-removal`.
 *
 * The package is loaded with a dynamic `import()` inside the browser at
 * call time, so ONNX Runtime Web / WASM / WebGPU never execute during
 * Next.js server-side rendering.
 */

export interface RemovalResult {
  /** PNG blob with transparency, same dimensions as the source image. */
  blob: Blob;
  backend: BackendLabel;
  durationMs: number;
}

function prefersWebGPU(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator;
}

/**
 * Remove the background from an image entirely on-device.
 *
 * On first use the ONNX model + WASM runtime are downloaded once and then
 * cached by the browser (IndexedDB / HTTP cache) — subsequent runs are
 * fully offline. `onProgress` reports model-download progress, then flips
 * to the (indeterminate) inference phase.
 */
export async function removeBackgroundLocal(
  source: Blob,
  onProgress?: (info: ProgressInfo) => void,
): Promise<RemovalResult> {
  if (typeof window === "undefined") {
    throw new Error("Background removal only runs in the browser.");
  }

  const { removeBackground } = await import("@imgly/background-removal");

  const startedAt = performance.now();
  const useGpuFirst = prefersWebGPU();

  const run = (device: "cpu" | "gpu") =>
    removeBackground(source, {
      device,
      // Balanced quality/size model (~80 MB, cached after first run).
      model: "isnet_fp16",
      output: { format: "image/png", quality: 1 },
      progress: (key: string, current: number, total: number) => {
        const ratio = total > 0 ? Math.min(1, current / total) : null;
        const isModel = /\.onnx($|\?)/i.test(key) || key.includes("isnet");
        onProgress?.({
          phase: "download",
          label: isModel ? "Downloading ONNX model" : "Loading runtime",
          ratio,
        });
      },
    });

  let blob: Blob;
  let backend: BackendLabel;
  try {
    blob = await run(useGpuFirst ? "gpu" : "cpu");
    backend = useGpuFirst ? "WebGPU" : "WASM";
  } catch (firstError) {
    if (!useGpuFirst) throw firstError;
    // WebGPU was advertised but adapter/session creation failed —
    // transparently retry on the WASM CPU backend.
    onProgress?.({
      phase: "download",
      label: "WebGPU unavailable — falling back to WASM",
      ratio: null,
    });
    blob = await run("cpu");
    backend = "WASM";
  }

  return { blob, backend, durationMs: performance.now() - startedAt };
}
