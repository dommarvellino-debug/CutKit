"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { Eye, EyeOff, Maximize, Minus, MoveHorizontal, Plus } from "lucide-react";
import type { BrushMode, BrushPoint, ViewMode } from "@/types/studio";

interface SplitComparatorProps {
  originalUrl: string;
  /** Preview canvas owned by the workspace (drawn imperatively). */
  canvasRef: RefObject<HTMLCanvasElement | null>;
  imageWidth: number;
  imageHeight: number;
  viewMode: ViewMode;
  split: number;
  onSplitChange: (value: number) => void;
  /** Hold-space peek: temporarily show the original full-frame. */
  peekOriginal: boolean;
  /** Manual paint mode; painting happens on the cutout layer. */
  brushMode: BrushMode;
  /** Brush diameter as % of the image's shorter side. */
  brushSizePct: number;
  /** Called for each painted segment, in image pixel coordinates. */
  onBrushSegment: (from: BrushPoint, to: BrushPoint) => void;
}

const STAGE_PADDING = 56; // px of breathing room around the fit stage
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
/** Opacity of the faint original shown underneath the cursor in Restore mode. */
const RESTORE_GHOST_OPACITY = 0.33;
/** Wheel-zoom sensitivity: exponential factor per pixel of wheel delta. */
const WHEEL_ZOOM_SENSITIVITY = 0.0016;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Interactive before/after stage: the processed cutout sits on a
 * transparency checkerboard; the original is clipped on top and revealed
 * by dragging the split handle. Sizes the stage to fit its container
 * (preserving aspect) and supports 25–300% zoom with scrolling.
 */
export function SplitComparator({
  originalUrl,
  canvasRef,
  imageWidth,
  imageHeight,
  viewMode,
  split,
  onSplitChange,
  peekOriginal,
  brushMode,
  brushSizePct,
  onBrushSegment,
}: SplitComparatorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const paintingRef = useRef(false);
  const lastBrushPointRef = useRef<BrushPoint | null>(null);
  const [fitSize, setFitSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [brushCursor, setBrushCursor] = useState<{ x: number; y: number } | null>(null);
  const [restoreGhost, setRestoreGhost] = useState(true);
  const [isPanning, setIsPanning] = useState(false);
  const brushActive = brushMode !== "off";

  // Synchronous mirror of zoom so rapid wheel events compound correctly
  // before React commits the new state.
  const zoomRef = useRef(1);
  const brushModeRef = useRef(brushMode);
  const pendingZoomFocusRef = useRef<{
    fx: number;
    fy: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const zoomRafRef = useRef<number | null>(null);
  const panningRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const applyZoom = useCallback((next: number) => {
    const clamped = clamp(next, MIN_ZOOM, MAX_ZOOM);
    zoomRef.current = clamped;
    setZoom(clamped);
  }, []);

  useEffect(() => {
    brushModeRef.current = brushMode;
  }, [brushMode]);

  // After a wheel zoom commits, scroll the container so the image point
  // that was under the cursor stays under the cursor.
  const applyPendingZoomFocus = useCallback(() => {
    zoomRafRef.current = null;
    const focus = pendingZoomFocusRef.current;
    pendingZoomFocusRef.current = null;
    const stage = stageRef.current;
    const container = containerRef.current;
    if (!focus || !stage || !container) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    container.scrollLeft += rect.left + focus.fx * rect.width - focus.clientX;
    container.scrollTop += rect.top + focus.fy * rect.height - focus.clientY;
  }, []);

  // Reset zoom whenever a new image is loaded.
  useEffect(() => {
    pendingZoomFocusRef.current = null;
    if (zoomRafRef.current !== null) {
      cancelAnimationFrame(zoomRafRef.current);
      zoomRafRef.current = null;
    }
    applyZoom(1);
  }, [originalUrl, applyZoom]);

  // Fit the stage inside the scroll container, preserving aspect ratio.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || imageWidth <= 0 || imageHeight <= 0) return;
    const compute = () => {
      const availW = Math.max(16, el.clientWidth - STAGE_PADDING);
      const availH = Math.max(16, el.clientHeight - STAGE_PADDING);
      const aspect = imageWidth / imageHeight;
      let w = availW;
      let h = w / aspect;
      if (h > availH) {
        h = availH;
        w = h * aspect;
      }
      setFitSize({ w: Math.floor(w), h: Math.floor(h) });
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [imageWidth, imageHeight]);

  // Mouse-wheel / trackpad zoom over the stage, anchored at the cursor.
  // - Plain wheel zooms while a brush (Erase/Restore) is active, so users
  //   can zoom into the area they are about to paint.
  // - Ctrl/Cmd + wheel zooms in every mode; this is also the gesture a
  //   trackpad pinch produces in Chrome/Edge/Firefox.
  // - Otherwise the wheel keeps its native scroll/pan behaviour, and
  //   Shift + wheel always pans (native horizontal scroll) instead.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const stage = stageRef.current;
      if (!stage || !(e.target instanceof Node) || !stage.contains(e.target)) return;
      const pinch = e.ctrlKey || e.metaKey;
      if (!pinch && brushModeRef.current === "off") return;
      if (!pinch && e.shiftKey) return;
      e.preventDefault();

      const rect = stage.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const fx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      const fy = clamp((e.clientY - rect.top) / rect.height, 0, 1);

      // Normalise line/page wheel deltas (Firefox) to pixels.
      const deltaPx =
        e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? el.clientHeight : 1);
      const factor = clamp(
        Math.exp(-deltaPx * WHEEL_ZOOM_SENSITIVITY),
        0.6,
        1.67,
      );
      const next = clamp(zoomRef.current * factor, MIN_ZOOM, MAX_ZOOM);
      if (next === zoomRef.current) return;
      applyZoom(next);

      pendingZoomFocusRef.current = { fx, fy, clientX: e.clientX, clientY: e.clientY };
      if (zoomRafRef.current === null) {
        zoomRafRef.current = requestAnimationFrame(applyPendingZoomFocus);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (zoomRafRef.current !== null) {
        cancelAnimationFrame(zoomRafRef.current);
        zoomRafRef.current = null;
      }
    };
  }, [applyPendingZoomFocus, applyZoom]);

  const updateSplitFromClientX = useCallback(
    (clientX: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return;
      onSplitChange(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100));
    },
    [onSplitChange],
  );

  /** Convert a pointer event to clamped image pixel coordinates. */
  const toImagePoint = useCallback(
    (clientX: number, clientY: number): BrushPoint | null => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return null;
      return {
        x: clamp(((clientX - rect.left) / rect.width) * imageWidth, 0, imageWidth),
        y: clamp(((clientY - rect.top) / rect.height) * imageHeight, 0, imageHeight),
      };
    },
    [imageWidth, imageHeight],
  );

  const updateBrushCursor = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    setBrushCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    // Middle-button drag pans the stage (handy while zoomed in to paint).
    if (e.button === 1) {
      e.preventDefault();
      paintingRef.current = false;
      draggingRef.current = false;
      panningRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: containerRef.current?.scrollLeft ?? 0,
        scrollTop: containerRef.current?.scrollTop ?? 0,
      };
      setIsPanning(true);
      return;
    }
    if (e.button !== 0) return;
    if (brushActive) {
      const point = toImagePoint(e.clientX, e.clientY);
      if (!point) return;
      e.preventDefault();
      paintingRef.current = true;
      lastBrushPointRef.current = point;
      onBrushSegment(point, point);
      updateBrushCursor(e);
      return;
    }
    if (viewMode !== "split" || peekOriginal) return;
    draggingRef.current = true;
    updateSplitFromClientX(e.clientX);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panningRef.current;
    if (pan && e.pointerId === pan.pointerId) {
      const container = containerRef.current;
      if (container) {
        container.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
        container.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
      }
      return;
    }
    if (brushActive) {
      updateBrushCursor(e);
      if (!paintingRef.current) return;
      const point = toImagePoint(e.clientX, e.clientY);
      const last = lastBrushPointRef.current;
      if (!point || !last) return;
      onBrushSegment(last, point);
      lastBrushPointRef.current = point;
      return;
    }
    if (!draggingRef.current) return;
    updateSplitFromClientX(e.clientX);
  };
  const endDrag = () => {
    draggingRef.current = false;
    paintingRef.current = false;
    lastBrushPointRef.current = null;
    panningRef.current = null;
    setIsPanning(false);
  };

  const onHandleKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onSplitChange(clamp(split - step, 0, 100));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onSplitChange(clamp(split + step, 0, 100));
    }
  };

  // While painting, always show the cutout being edited.
  const effectiveMode: ViewMode = peekOriginal
    ? "original"
    : brushActive
      ? "cutout"
      : viewMode;
  // In Restore mode, keep a faint copy of the original photo (background
  // included) over the cutout so users can see what lies underneath the
  // erased area they are about to paint back.
  const showRestoreGhost =
    brushMode === "restore" && restoreGhost && !peekOriginal;
  const stageW = Math.round(fitSize.w * zoom);
  const stageH = Math.round(fitSize.h * zoom);
  const brushDiameterDisplay =
    imageWidth > 0
      ? ((brushSizePct / 100) * Math.min(imageWidth, imageHeight) * stageW) / imageWidth
      : 0;
  const chipClass =
    "pointer-events-none absolute top-3 z-30 rounded border border-white/15 bg-black/60 px-2 py-1 font-mono text-[9px] font-medium tracking-[0.16em] text-zinc-100 uppercase backdrop-blur-sm";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={containerRef}
        className="studio-grid cutkit-scroll min-h-0 flex-1 overflow-auto"
      >
        <div className="flex min-h-full min-w-full w-max">
          <div
            ref={stageRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerLeave={() => setBrushCursor(null)}
            style={{ width: stageW, height: stageH }}
            className={`relative m-auto shrink-0 overflow-hidden rounded-[4px] shadow-2xl ring-1 ring-white/10 select-none ${
              isPanning
                ? "cursor-grabbing touch-none"
                : brushActive
                  ? "cursor-none touch-none"
                  : effectiveMode === "split"
                    ? "cursor-ew-resize touch-none"
                    : ""
            }`}
          >
            {/* Transparency checkerboard under the cutout */}
            <div className="checkerboard absolute inset-0" aria-hidden="true" />

            {/* Processed cutout (preview canvas, full resolution) */}
            <canvas
              ref={canvasRef}
              className={`absolute inset-0 h-full w-full ${
                effectiveMode === "original" ? "invisible" : ""
              }`}
              aria-label="Processed cutout preview"
            />

            {/* Restore ghost: faint original (with its background) so the
                area about to be restored stays visible under the brush. */}
            {showRestoreGhost && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={originalUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="pointer-events-none absolute inset-0 z-10 h-full w-full object-cover"
                style={{ opacity: RESTORE_GHOST_OPACITY }}
              />
            )}

            {/* Original, clipped to the left of the split handle */}
            {effectiveMode !== "cutout" && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={originalUrl}
                alt="Original"
                draggable={false}
                className="absolute inset-0 z-20 h-full w-full object-cover"
                style={
                  effectiveMode === "split"
                    ? { clipPath: `inset(0 ${100 - split}% 0 0)` }
                    : undefined
                }
              />
            )}

            {brushMode === "restore" && !peekOriginal && (
              <button
                type="button"
                aria-pressed={restoreGhost}
                title="Show the original photo faintly underneath while restoring"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setRestoreGhost((v) => !v)}
                className="absolute top-3 left-3 z-30 inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/15 bg-black/60 px-2 py-1 font-mono text-[9px] font-medium tracking-[0.16em] text-zinc-100 uppercase backdrop-blur-sm transition-colors hover:bg-black/80"
              >
                {restoreGhost ? (
                  <Eye size={11} strokeWidth={1.5} className="text-accent" />
                ) : (
                  <EyeOff size={11} strokeWidth={1.5} className="text-zinc-400" />
                )}
                Original ghost
              </button>
            )}

            {effectiveMode !== "cutout" && (
              <span className={`${chipClass} left-3`}>Original</span>
            )}
            {effectiveMode !== "original" && (
              <span className={`${chipClass} right-3`}>Cutout</span>
            )}

            {effectiveMode === "split" && (
              <div
                className="absolute top-0 bottom-0 z-30 w-px -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
                style={{ left: `${split}%` }}
              >
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Before / after split position"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(split)}
                  onKeyDown={onHandleKeyDown}
                  className="absolute top-1/2 left-1/2 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize place-items-center rounded-full bg-white text-zinc-950 shadow-lg ring-1 ring-black/30 focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <MoveHorizontal size={16} strokeWidth={1.5} />
                </div>
              </div>
            )}

            {brushActive && brushCursor && brushDiameterDisplay > 0 && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute z-40 rounded-full border-2 ${
                  brushMode === "erase"
                    ? "border-red-300/90 bg-red-400/10"
                    : "border-accent bg-accent/10"
                }`}
                style={{
                  width: brushDiameterDisplay,
                  height: brushDiameterDisplay,
                  left: brushCursor.x,
                  top: brushCursor.y,
                  transform: "translate(-50%, -50%)",
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Zoom + shortcut hints */}
      <div className="absolute bottom-3 left-3 z-40 flex items-center gap-1 rounded-lg border border-line bg-panel/90 p-1 backdrop-blur-sm">
        <button
          type="button"
          aria-label="Zoom out"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => applyZoom(Math.round((zoomRef.current - 0.25) * 100) / 100)}
          className="grid h-7 w-7 place-items-center rounded-md text-zinc-300 transition-colors hover:bg-panel-2 hover:text-zinc-50 disabled:opacity-35"
        >
          <Minus size={14} strokeWidth={1.5} />
        </button>
        <span className="min-w-11 text-center font-mono text-[11px] text-zinc-200 tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => applyZoom(Math.round((zoomRef.current + 0.25) * 100) / 100)}
          className="grid h-7 w-7 place-items-center rounded-md text-zinc-300 transition-colors hover:bg-panel-2 hover:text-zinc-50 disabled:opacity-35"
        >
          <Plus size={14} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label="Fit to screen"
          onClick={() => applyZoom(1)}
          className="grid h-7 w-7 place-items-center rounded-md text-zinc-300 transition-colors hover:bg-panel-2 hover:text-zinc-50"
        >
          <Maximize size={13} strokeWidth={1.5} />
        </button>
      </div>

      <p className="pointer-events-none absolute right-3 bottom-3 z-40 hidden font-mono text-[9px] tracking-[0.14em] text-zinc-500 uppercase lg:block">
        {brushActive
          ? brushMode === "erase"
            ? "Erase — paint to remove · Scroll to zoom"
            : "Restore — paint over the faint original · Scroll to zoom"
          : "Drag = compare · Hold Space = original · Ctrl+scroll = zoom"}
      </p>
    </div>
  );
}
