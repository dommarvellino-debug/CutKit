import {
  EXPORT_MIME,
  getGradient,
  type BrushPoint,
  type ExportFormat,
  type StudioBackground,
  type ToneSettings,
} from "@/types/studio";

/**
 * Canvas compositing pipeline: tone-adjust the cutout, place it on the
 * chosen backdrop (transparent / solid / editorial gradient), apply
 * padding + corner-radius framing, and encode exports.
 *
 * All functions must only be called in the browser.
 */

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let i = 1; i < units.length && value >= 1024; i++) {
    value /= 1024;
    unit = units[i];
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${unit}`;
}

export function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode that image file."));
    img.src = url;
  });
}

export function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  return loadImageFromUrl(url).finally(() => URL.revokeObjectURL(url));
}

/** Strip directory/extension and unsafe characters from a file name. */
export function sanitizeBaseName(name: string): string {
  const withoutExt = name.replace(/\.[a-z0-9]+$/i, "");
  const cleaned = withoutExt
    .replace(/[^\w-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || "image";
}

export type CutoutSource = HTMLImageElement | HTMLCanvasElement;

export function sourceSize(source: CutoutSource): { width: number; height: number } {
  if (source instanceof HTMLCanvasElement) {
    return { width: source.width, height: source.height };
  }
  return {
    width: source.naturalWidth || source.width,
    height: source.naturalHeight || source.height,
  };
}

export interface ComposeOptions {
  /** Decoded transparent cutout (same size as the original), optionally brush-edited. */
  source: CutoutSource;
  background: StudioBackground;
  /** 0–25 (% of the shorter side, inset on every side). */
  paddingPct: number;
  /** 0–50 (% of the shorter side) — rounds the export-frame corners. */
  radiusPct: number;
  tone: ToneSettings;
  /**
   * Matte color painted under everything (used for JPEG export so
   * transparency never encodes as black). When set, corner-radius
   * clearing is skipped so the matte shows through instead.
   */
  flattenColor?: string | null;
}

function paintBackground(
  ctx: CanvasRenderingContext2D,
  background: StudioBackground,
  width: number,
  height: number,
): void {
  if (background.kind === "solid") {
    ctx.fillStyle = background.color;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  if (background.kind === "gradient") {
    const g = getGradient(background.gradientId);
    const rad = (g.angleDeg * Math.PI) / 180;
    const cx = width / 2;
    const cy = height / 2;
    const half = Math.hypot(width, height) / 2;
    const gradient = ctx.createLinearGradient(
      cx - Math.cos(rad) * half,
      cy - Math.sin(rad) * half,
      cx + Math.cos(rad) * half,
      cy + Math.sin(rad) * half,
    );
    gradient.addColorStop(0, g.from);
    gradient.addColorStop(1, g.to);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
}

/**
 * Composite the toned cutout onto the chosen backdrop and return a new
 * full-resolution canvas. The source image is never mutated.
 */
export function composeCutout(opts: ComposeOptions): HTMLCanvasElement {
  const { source, background, paddingPct, radiusPct, tone } = opts;
  const { width, height } = sourceSize(source);

  // 1. Tone-adjust the cutout on its own full-size layer. Using
  //    `source-atop` for warmth keeps transparent pixels untouched.
  const subject = document.createElement("canvas");
  subject.width = width;
  subject.height = height;
  const sctx = subject.getContext("2d");
  if (!sctx) throw new Error("Canvas 2D context unavailable.");
  sctx.filter = `brightness(${tone.exposure / 100}) contrast(${tone.contrast / 100}) saturate(${tone.saturation / 100})`;
  sctx.drawImage(source, 0, 0, width, height);
  sctx.filter = "none";
  if (tone.warmth !== 0) {
    const alpha = (Math.abs(tone.warmth) / 50) * 0.16;
    sctx.globalCompositeOperation = "source-atop";
    sctx.fillStyle =
      tone.warmth > 0
        ? `rgba(255, 150, 40, ${alpha})`
        : `rgba(70, 130, 255, ${alpha})`;
    sctx.fillRect(0, 0, width, height);
    sctx.globalCompositeOperation = "source-over";
  }

  // 2. Output canvas: matte (JPEG) → backdrop → framed subject.
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  if (opts.flattenColor) {
    ctx.fillStyle = opts.flattenColor;
    ctx.fillRect(0, 0, width, height);
  }
  paintBackground(ctx, background, width, height);

  const shortSide = Math.min(width, height);
  const inset = (paddingPct / 100) * shortSide;
  const boxW = Math.max(1, width - inset * 2);
  const boxH = Math.max(1, height - inset * 2);
  const scale = Math.min(boxW / width, boxH / height);
  const dw = width * scale;
  const dh = height * scale;
  const dx = (width - dw) / 2;
  const dy = (height - dh) / 2;
  ctx.drawImage(subject, dx, dy, dw, dh);

  // 3. Corner radius: clear everything outside a full-frame rounded
  //    rect (skipped when flattened for JPEG — see ComposeOptions).
  const radiusPx = (radiusPct / 100) * shortSide;
  if (radiusPx > 0 && !opts.flattenColor && typeof ctx.roundRect === "function") {
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.roundRect(0, 0, width, height, radiusPx);
    ctx.fill("evenodd");
    ctx.restore();
  }

  return canvas;
}

/** Encode a canvas to a Blob in the requested format/quality. */
export function encodeCanvas(
  canvas: HTMLCanvasElement,
  format: ExportFormat,
  qualityPct: number,
): Promise<Blob> {
  const mime = EXPORT_MIME[format];
  const quality = mime === "image/png" ? undefined : qualityPct / 100;
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Failed to encode ${format} export.`));
      },
      mime,
      quality,
    );
  });
}

/** Draw a composed canvas into a target canvas (preview surface). */
export function drawIntoCanvas(
  target: HTMLCanvasElement,
  source: HTMLCanvasElement,
): void {
  if (target.width !== source.width || target.height !== source.height) {
    target.width = source.width;
    target.height = source.height;
  }
  const ctx = target.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(source, 0, 0);
}

/* ------------------------------------------------------------------ */
/* Manual brush editing (erase / restore over the AI cutout)           */
/* ------------------------------------------------------------------ */

/** Create the full-resolution editable copy of an AI cutout. */
export function createEditableCutout(source: HTMLImageElement): HTMLCanvasElement {
  const { width, height } = sourceSize(source);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");
  ctx.drawImage(source, 0, 0);
  return canvas;
}

function strokeSegment(
  ctx: CanvasRenderingContext2D,
  from: BrushPoint,
  to: BrushPoint,
  radiusPx: number,
  offsetX = 0,
  offsetY = 0,
): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = radiusPx * 2;
  ctx.beginPath();
  if (from.x === to.x && from.y === to.y) {
    // Zero-length strokes don't reliably render — draw a dot instead.
    ctx.arc(from.x - offsetX, from.y - offsetY, radiusPx, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(from.x - offsetX, from.y - offsetY);
  ctx.lineTo(to.x - offsetX, to.y - offsetY);
  ctx.stroke();
}

/**
 * Erase one brush segment from the editable cutout (`destination-out`).
 * `opacity` is 0–1.
 */
export function applyEraseSegment(
  target: HTMLCanvasElement,
  from: BrushPoint,
  to: BrushPoint,
  radiusPx: number,
  opacity: number,
): void {
  const ctx = target.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.strokeStyle = `rgba(0, 0, 0, ${opacity})`;
  ctx.fillStyle = `rgba(0, 0, 0, ${opacity})`;
  strokeSegment(ctx, from, to, radiusPx);
  ctx.restore();
}

/**
 * Restore one brush segment from the pristine AI cutout: the source is
 * masked by the stroke (`destination-in`) inside a small bounding-box
 * temp canvas, then composited back onto the editable layer.
 */
export function applyRestoreSegment(
  target: HTMLCanvasElement,
  source: CutoutSource,
  from: BrushPoint,
  to: BrushPoint,
  radiusPx: number,
  opacity: number,
): void {
  const pad = radiusPx + 1;
  const minX = Math.max(0, Math.floor(Math.min(from.x, to.x) - pad));
  const minY = Math.max(0, Math.floor(Math.min(from.y, to.y) - pad));
  const maxX = Math.min(target.width, Math.ceil(Math.max(from.x, to.x) + pad));
  const maxY = Math.min(target.height, Math.ceil(Math.max(from.y, to.y) + pad));
  const w = maxX - minX;
  const h = maxY - minY;
  if (w <= 0 || h <= 0) return;

  // Mask: the brush stroke itself.
  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const mctx = mask.getContext("2d");
  if (!mctx) return;
  mctx.strokeStyle = "#FFFFFF";
  mctx.fillStyle = "#FFFFFF";
  strokeSegment(mctx, from, to, radiusPx, minX, minY);

  // Patch: source pixels kept only where the mask is painted.
  const patch = document.createElement("canvas");
  patch.width = w;
  patch.height = h;
  const pctx = patch.getContext("2d");
  if (!pctx) return;
  pctx.drawImage(source, minX, minY, w, h, 0, 0, w, h);
  pctx.globalCompositeOperation = "destination-in";
  pctx.drawImage(mask, 0, 0);

  const ctx = target.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.drawImage(patch, minX, minY);
  ctx.restore();
}
