"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { AlertTriangle, Loader2, ShieldCheck, X } from "lucide-react";
import { DropzoneOverlay } from "@/components/DropzoneOverlay";
import { InspectorPanel } from "@/components/InspectorPanel";
import { SplitComparator } from "@/components/SplitComparator";
import { TelemetryBadge, formatInference } from "@/components/TelemetryBadge";
import {
  applyEraseSegment,
  applyRestoreSegment,
  composeCutout,
  createEditableCutout,
  drawIntoCanvas,
  encodeCanvas,
  formatBytes,
  loadImageFromUrl,
  sanitizeBaseName,
} from "@/lib/canvasProcessor";
import { removeBackgroundLocal } from "@/lib/removeBg";
import {
  DEFAULT_BACKGROUND,
  DEFAULT_TONE,
  EXPORT_MIME,
  extensionFor,
  getGradient,
  type BrushMode,
  type BrushPoint,
  type ExportFormat,
  type ImageTelemetry,
  type ProgressInfo,
  type StageStatus,
  type StudioBackground,
  type ToneSettings,
  type ViewMode,
} from "@/types/studio";

const MODEL_HINT =
  "If this is your first run, an internet connection is needed once to download the ONNX model (~80 MB). It is then cached in this browser and later runs work fully offline.";

export function StudioWorkspace() {
  const [status, setStatus] = useState<StageStatus>("empty");
  const [originalUrl, setOriginalUrl] = useState("");
  const [telemetry, setTelemetry] = useState<ImageTelemetry | null>(null);
  const [progress, setProgress] = useState<ProgressInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [split, setSplit] = useState(50);
  const [peekOriginal, setPeekOriginal] = useState(false);

  const [background, setBackground] = useState<StudioBackground>(DEFAULT_BACKGROUND);
  const [paddingPct, setPaddingPct] = useState(0);
  const [radiusPct, setRadiusPct] = useState(0);
  const [tone, setTone] = useState<ToneSettings>(DEFAULT_TONE);

  const [brushMode, setBrushMode] = useState<BrushMode>("off");
  const [brushSizePct, setBrushSizePct] = useState(8);
  const [brushOpacity, setBrushOpacity] = useState(100);
  const [hasEdits, setHasEdits] = useState(false);
  const [editVersion, setEditVersion] = useState(0);

  const [exportFormat, setExportFormat] = useState<ExportFormat>("PNG");
  const [quality, setQuality] = useState(85);
  const [estimatedBytes, setEstimatedBytes] = useState<number | null>(null);
  const [baseName, setBaseName] = useState("image");
  const [copied, setCopied] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cutoutImageRef = useRef<HTMLImageElement | null>(null);
  /** Full-res editable copy of the cutout that brush strokes paint onto. */
  const editableCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recomposeRafRef = useRef<number | null>(null);
  const latestComposedRef = useRef<HTMLCanvasElement | null>(null);
  const originalUrlRef = useRef("");
  const telemetryRef = useRef<ImageTelemetry | null>(null);
  const runIdRef = useRef(0);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    telemetryRef.current = telemetry;
  }, [telemetry]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (recomposeRafRef.current !== null) cancelAnimationFrame(recomposeRafRef.current);
      if (originalUrlRef.current) URL.revokeObjectURL(originalUrlRef.current);
    };
  }, []);

  const commitOriginalUrl = useCallback((url: string) => {
    originalUrlRef.current = url;
    setOriginalUrl(url);
  }, []);

  /** Matte color JPEG exports flatten onto (transparency has no alpha). */
  const resolveFlattenColor = useCallback((): string => {
    if (background.kind === "transparent") return "#FFFFFF";
    if (background.kind === "solid") return background.color;
    return getGradient(background.gradientId).to;
  }, [background]);

  /* ------------------------------ loading ------------------------------ */

  const loadFromBlob = useCallback(
    async (blob: Blob, name: string) => {
      const runId = ++runIdRef.current;
      const prevUrl = originalUrlRef.current;
      const prevTelemetry = telemetryRef.current;
      const url = URL.createObjectURL(blob);

      setErrorMsg(null);
      setCopied(false);
      setEstimatedBytes(null);
      setStatus("processing");
      setProgress({ phase: "download", label: "Preparing image", ratio: null });
      commitOriginalUrl(url);

      try {
        const img = await loadImageFromUrl(url);
        if (runIdRef.current !== runId) {
          URL.revokeObjectURL(url);
          return;
        }
        setTelemetry({
          width: img.naturalWidth,
          height: img.naturalHeight,
          originalBytes: blob.size,
          inferenceMs: null,
          backend: null,
          fileName: name,
        });
        setBaseName(sanitizeBaseName(name));

        const result = await removeBackgroundLocal(blob, (info) => {
          if (runIdRef.current !== runId) return;
          if (info.phase === "download" && info.ratio !== null && info.ratio >= 1) {
            setProgress({ phase: "inference", label: "Removing background", ratio: null });
          } else {
            setProgress(info);
          }
        });
        if (runIdRef.current !== runId) return;

        const cutoutUrl = URL.createObjectURL(result.blob);
        const cutoutImg = await loadImageFromUrl(cutoutUrl);
        URL.revokeObjectURL(cutoutUrl);
        if (runIdRef.current !== runId) return;

        cutoutImageRef.current = cutoutImg;
        editableCanvasRef.current = createEditableCutout(cutoutImg);
        setHasEdits(false);
        if (prevUrl && prevUrl !== url) URL.revokeObjectURL(prevUrl);
        setTelemetry((prev) =>
          prev
            ? { ...prev, inferenceMs: result.durationMs, backend: result.backend }
            : prev,
        );
        setProgress(null);
        setStatus("ready");
      } catch (err) {
        if (runIdRef.current !== runId) {
          URL.revokeObjectURL(url);
          return;
        }
        console.error("CutKit processing failed:", err);
        // Roll back to the previous image (if any) so the studio stays usable.
        URL.revokeObjectURL(url);
        commitOriginalUrl(prevUrl);
        setTelemetry(prevTelemetry);
        setProgress(null);
        setStatus(prevUrl ? "ready" : "error");
        const detail = err instanceof Error ? err.message : "Unknown error.";
        setErrorMsg(`Background removal failed. ${MODEL_HINT} (${detail})`);
      }
    },
    [commitOriginalUrl],
  );

  const handleFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith("image/")) {
        setErrorMsg("That file doesn't look like an image. Please use a PNG, JPG or WebP.");
        return;
      }
      void loadFromBlob(file, file.name || "pasted-image.png");
    },
    [loadFromBlob],
  );

  const loadSample = useCallback(async () => {
    try {
      const res = await fetch("/sample.jpg");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      await loadFromBlob(blob, "sample.jpg");
    } catch (err) {
      console.error("Failed to load sample:", err);
      setStatus((s) => (originalUrlRef.current ? s : "error"));
      setErrorMsg("Could not load the bundled sample photo. Check your connection and try again.");
    }
  }, [loadFromBlob]);

  /* --------------------------- compositing ----------------------------- */

  useEffect(() => {
    if (status !== "ready") return;
    const source = editableCanvasRef.current ?? cutoutImageRef.current;
    if (!source) return;

    let composed: HTMLCanvasElement;
    try {
      composed = composeCutout({
        source,
        background,
        paddingPct,
        radiusPct,
        tone,
        flattenColor: null,
      });
    } catch (err) {
      console.error("Compose failed:", err);
      return;
    }
    latestComposedRef.current = composed;
    if (previewCanvasRef.current) drawIntoCanvas(previewCanvasRef.current, composed);

    // Live export-size estimate (debounced real encode).
    const runId = runIdRef.current;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const exportCanvas =
            exportFormat === "JPEG"
              ? composeCutout({
                  source,
                  background,
                  paddingPct,
                  radiusPct,
                  tone,
                  flattenColor: resolveFlattenColor(),
                })
              : composed;
          const blob = await encodeCanvas(exportCanvas, exportFormat, quality);
          if (runIdRef.current === runId) setEstimatedBytes(blob.size);
        } catch {
          if (runIdRef.current === runId) setEstimatedBytes(null);
        }
      })();
    }, 350);
    return () => clearTimeout(timer);
  }, [
    status,
    background,
    paddingPct,
    radiusPct,
    tone,
    exportFormat,
    quality,
    resolveFlattenColor,
    editVersion,
  ]);

  /* ------------------------- spacebar peek ----------------------------- */

  useEffect(() => {
    if (status !== "ready") {
      setPeekOriginal(false);
      return;
    }
    const isFormTarget = (t: EventTarget | null) =>
      t instanceof HTMLInputElement ||
      t instanceof HTMLTextAreaElement ||
      t instanceof HTMLSelectElement ||
      (t instanceof HTMLElement && t.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || isFormTarget(e.target)) return;
      e.preventDefault();
      setPeekOriginal(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setPeekOriginal(false);
    };
    const onBlur = () => setPeekOriginal(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [status]);

  /* ---------------------------- brush edits ---------------------------- */

  const scheduleRecompose = useCallback(() => {
    if (recomposeRafRef.current !== null) return;
    recomposeRafRef.current = requestAnimationFrame(() => {
      recomposeRafRef.current = null;
      setEditVersion((v) => v + 1);
    });
  }, []);

  const handleBrushSegment = useCallback(
    (from: BrushPoint, to: BrushPoint) => {
      const editable = editableCanvasRef.current;
      const pristine = cutoutImageRef.current;
      if (!editable || !pristine || brushMode === "off") return;
      const minSide = Math.min(editable.width, editable.height);
      const radiusPx = Math.max(1, ((brushSizePct / 100) * minSide) / 2);
      const opacity = brushOpacity / 100;
      if (brushMode === "erase") {
        applyEraseSegment(editable, from, to, radiusPx, opacity);
      } else {
        applyRestoreSegment(editable, pristine, from, to, radiusPx, opacity);
      }
      setHasEdits(true);
      scheduleRecompose();
    },
    [brushMode, brushSizePct, brushOpacity, scheduleRecompose],
  );

  const handleBrushModeChange = useCallback((mode: BrushMode) => {
    setBrushMode(mode);
    // Painting needs the cutout visible, not the split overlay.
    if (mode !== "off") setViewMode("cutout");
  }, []);

  const handleResetEdits = useCallback(() => {
    const pristine = cutoutImageRef.current;
    if (!pristine) return;
    editableCanvasRef.current = createEditableCutout(pristine);
    setHasEdits(false);
    setEditVersion((v) => v + 1);
  }, []);

  /* ------------------------------ export ------------------------------- */

  const buildExportCanvas = useCallback((): HTMLCanvasElement | null => {
    const source = editableCanvasRef.current ?? cutoutImageRef.current;
    if (!source) return null;
    if (exportFormat === "JPEG") {
      return composeCutout({
        source,
        background,
        paddingPct,
        radiusPct,
        tone,
        flattenColor: resolveFlattenColor(),
      });
    }
    return (
      latestComposedRef.current ??
      composeCutout({ source, background, paddingPct, radiusPct, tone })
    );
  }, [exportFormat, background, paddingPct, radiusPct, tone, resolveFlattenColor]);

  const handleDownload = useCallback(async () => {
    const canvas = buildExportCanvas();
    if (!canvas) return;
    setIsExporting(true);
    try {
      const blob = await encodeCanvas(canvas, exportFormat, quality);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${sanitizeBaseName(baseName) || "image"}-cutout.${extensionFor(exportFormat)}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      console.error("Download failed:", err);
      setErrorMsg("Export failed in this browser. Try a smaller image or a different format.");
    } finally {
      setIsExporting(false);
    }
  }, [buildExportCanvas, exportFormat, quality, baseName]);

  const handleCopy = useCallback(async () => {
    const canvas = buildExportCanvas();
    if (!canvas) return;
    try {
      if (!("ClipboardItem" in window)) {
        throw new Error("Clipboard image writing is not supported in this browser.");
      }
      const blob = await encodeCanvas(canvas, "PNG", 100);
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Copy failed:", err);
      setErrorMsg(
        "Copy to clipboard failed — your browser may block it outside a secure context. Use Download instead.",
      );
    }
  }, [buildExportCanvas]);

  /* ------------------------------ render ------------------------------- */

  const hasImage = originalUrl.length > 0;
  const ready = status === "ready";
  const savingsPct =
    estimatedBytes !== null && telemetry && telemetry.originalBytes > 0
      ? Math.round(((telemetry.originalBytes - estimatedBytes) / telemetry.originalBytes) * 100)
      : null;

  return (
    <div className="flex min-h-dvh flex-col bg-obsidian text-zinc-50 lg:h-dvh lg:overflow-hidden">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel px-4">
        <Image
          src="/logo.png"
          alt="CutKit logo"
          width={32}
          height={32}
          priority
          className="h-8 w-8 shrink-0 rounded-md"
        />
        <div className="leading-none">
          <p className="text-sm font-semibold tracking-[0.22em]">CUTKIT</p>
          <p className="mt-1 font-mono text-[9px] tracking-[0.16em] text-zinc-500 uppercase">
            Background removal studio
          </p>
        </div>

        <div className="ml-auto hidden items-center gap-2 md:flex">
          <TelemetryBadge
            label="Resolution"
            value={
              telemetry ? `${telemetry.width} × ${telemetry.height}` : "—"
            }
          />
          <TelemetryBadge
            label="Inference"
            value={formatInference(telemetry?.inferenceMs ?? null, telemetry?.backend ?? null)}
            title="Time for the on-device ONNX model to remove the background"
          />
          <span className="inline-flex items-center gap-1.5 rounded-md border border-accent/30 bg-accent/10 px-2.5 py-1.5 font-mono text-[10px] font-medium tracking-[0.12em] text-accent uppercase">
            <ShieldCheck size={12} strokeWidth={1.5} />
            100% on-device
          </span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Stage */}
        <main className="flex min-h-[54dvh] min-w-0 flex-1 flex-col lg:min-h-0">
          {errorMsg && (
            <div className="mx-3 mt-3 flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-3 sm:mx-4">
              <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-red-400" />
              <p className="flex-1 text-sm leading-relaxed text-red-200">{errorMsg}</p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void loadSample()}
                  className="h-7 rounded-md border border-red-400/40 px-2.5 text-xs font-medium text-red-100 transition-colors hover:bg-red-500/20"
                >
                  Try sample
                </button>
                <button
                  type="button"
                  aria-label="Dismiss error"
                  onClick={() => setErrorMsg(null)}
                  className="grid h-7 w-7 place-items-center rounded-md text-red-200 transition-colors hover:bg-red-500/20"
                >
                  <X size={14} strokeWidth={1.5} />
                </button>
              </div>
            </div>
          )}

          {!hasImage ? (
            <div className="studio-grid grid flex-1 place-items-center overflow-y-auto p-4 sm:p-8">
              <DropzoneOverlay
                onFile={handleFile}
                onLoadSample={() => void loadSample()}
                showIdle
              />
            </div>
          ) : status === "processing" ? (
            <>
              <div className="studio-grid relative flex flex-1 items-center justify-center overflow-hidden p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={originalUrl}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover opacity-25 blur-[2px]"
                />
                <div className="relative w-full max-w-sm rounded-xl border border-line bg-panel/95 p-5 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <p className="inline-flex items-center gap-2 font-mono text-[10px] tracking-[0.14em] text-zinc-400 uppercase">
                      <Loader2 size={13} strokeWidth={1.5} className="animate-spin text-accent" />
                      {progress?.label ?? "Processing"}
                    </p>
                    <p className="font-mono text-[11px] text-zinc-300 tabular-nums">
                      {progress?.ratio != null
                        ? `${Math.round(progress.ratio * 100)}%`
                        : "···"}
                    </p>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-panel-2">
                    <div
                      className={`h-full rounded-full bg-accent transition-[width] duration-200 ${
                        progress?.ratio == null ? "animate-pulse" : ""
                      }`}
                      style={{
                        width: `${progress?.ratio != null ? progress.ratio * 100 : 45}%`,
                      }}
                    />
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-zinc-400">
                    First run downloads the ONNX model (~80 MB) and caches it in
                    this browser. Later runs are fully offline.
                  </p>
                  <p className="mt-2 font-mono text-[9px] tracking-[0.14em] text-zinc-600 uppercase">
                    Your image never leaves this device
                  </p>
                </div>
              </div>
              <DropzoneOverlay
                onFile={handleFile}
                onLoadSample={() => void loadSample()}
                showIdle={false}
              />
            </>
          ) : (
            <>
              <SplitComparator
                originalUrl={originalUrl}
                canvasRef={previewCanvasRef}
                imageWidth={telemetry?.width ?? 0}
                imageHeight={telemetry?.height ?? 0}
                viewMode={viewMode}
                split={split}
                onSplitChange={setSplit}
                peekOriginal={peekOriginal}
                brushMode={brushMode}
                brushSizePct={brushSizePct}
                onBrushSegment={handleBrushSegment}
              />
              <DropzoneOverlay
                onFile={handleFile}
                onLoadSample={() => void loadSample()}
                showIdle={false}
              />
            </>
          )}
        </main>

        {/* Inspector */}
        <aside className="cutkit-scroll w-full shrink-0 border-t border-line bg-panel lg:w-[344px] lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <InspectorPanel
            disabled={!ready}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            background={background}
            onBackgroundChange={setBackground}
            paddingPct={paddingPct}
            onPaddingChange={setPaddingPct}
            radiusPct={radiusPct}
            onRadiusChange={setRadiusPct}
            tone={tone}
            onToneChange={(nextTone) => setTone(nextTone)}
            brushMode={brushMode}
            onBrushModeChange={handleBrushModeChange}
            brushSizePct={brushSizePct}
            onBrushSizeChange={setBrushSizePct}
            brushOpacity={brushOpacity}
            onBrushOpacityChange={setBrushOpacity}
            hasEdits={hasEdits}
            onResetEdits={handleResetEdits}
            exportFormat={exportFormat}
            onExportFormatChange={setExportFormat}
            quality={quality}
            onQualityChange={setQuality}
            estimatedBytes={estimatedBytes}
            estimatedReady={ready}
            originalBytes={telemetry?.originalBytes ?? 0}
            baseName={baseName}
            onBaseNameChange={setBaseName}
            onDownload={() => void handleDownload()}
            onCopy={() => void handleCopy()}
            copied={copied}
            isExporting={isExporting}
          />
        </aside>
      </div>

      {/* Status bar (desktop) */}
      <footer className="hidden h-8 shrink-0 items-center justify-between border-t border-line bg-panel px-4 font-mono text-[10px] tracking-wide text-zinc-500 uppercase lg:flex">
        <p>Drop anywhere · Ctrl/⌘+V paste · Space = peek original · Drag = compare · Brush = erase / restore · Scroll / pinch = zoom</p>
        <p className="tabular-nums">
          {telemetry
            ? `${telemetry.width} × ${telemetry.height} · ${formatInference(telemetry.inferenceMs, telemetry.backend)} · ${formatBytes(telemetry.originalBytes)} → ${estimatedBytes !== null ? formatBytes(estimatedBytes) : "—"}${savingsPct !== null ? ` (${savingsPct >= 0 ? "-" : "+"}${Math.abs(savingsPct)}%)` : ""} · ${exportFormat}`
            : "No image loaded · Model: ONNX (isnet_fp16) · Runs in " + EXPORT_MIME.PNG}
        </p>
      </footer>
    </div>
  );
}
