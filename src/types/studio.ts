/**
 * Shared editor state types and presets for the CutKit studio.
 * Everything here is plain data — safe to import from server components.
 */

export type ViewMode = "split" | "cutout" | "original";

/** Manual paint editing over the AI cutout. */
export type BrushMode = "off" | "erase" | "restore";

/** Point in source-image pixel coordinates. */
export interface BrushPoint {
  x: number;
  y: number;
}

export type BackgroundKind = "transparent" | "solid" | "gradient";

export interface StudioBackground {
  kind: BackgroundKind;
  /** Hex color used when kind === "solid" (also the custom picker value). */
  color: string;
  /** Gradient id from EDITORIAL_GRADIENTS when kind === "gradient". */
  gradientId: string;
}

export interface EditorialGradient {
  id: string;
  name: string;
  from: string;
  to: string;
  /** Canvas/CSS gradient angle in degrees. */
  angleDeg: number;
}

/** Three subtle, curated studio backdrops (no purple/blue AI clichés). */
export const EDITORIAL_GRADIENTS: EditorialGradient[] = [
  { id: "charcoal", name: "Charcoal", from: "#2C2C32", to: "#101013", angleDeg: 135 },
  { id: "warm-paper", name: "Warm Paper", from: "#F1E9D9", to: "#D9C6A6", angleDeg: 135 },
  { id: "sage", name: "Sage", from: "#C6CFC0", to: "#8B9684", angleDeg: 135 },
];

export function gradientCss(g: EditorialGradient): string {
  return `linear-gradient(${g.angleDeg}deg, ${g.from}, ${g.to})`;
}

export function getGradient(id: string): EditorialGradient {
  return EDITORIAL_GRADIENTS.find((g) => g.id === id) ?? EDITORIAL_GRADIENTS[0];
}

export const SOLID_SWATCHES: { name: string; value: string }[] = [
  { name: "White", value: "#FFFFFF" },
  { name: "Obsidian", value: "#09090B" },
  { name: "Zinc", value: "#E4E4E7" },
  { name: "Signal Red", value: "#EF4444" },
  { name: "Studio Blue", value: "#3B82F6" },
];

export const DEFAULT_BACKGROUND: StudioBackground = {
  kind: "transparent",
  color: "#FFFFFF",
  gradientId: "charcoal",
};

/* ------------------------------------------------------------------ */
/* Tone adjustments                                                    */
/* ------------------------------------------------------------------ */

export interface ToneSettings {
  /** Brightness multiplier, 50–150 (%). */
  exposure: number;
  /** Contrast multiplier, 50–150 (%). */
  contrast: number;
  /** Saturation multiplier, 0–200 (%). */
  saturation: number;
  /** -50 (cool) … +50 (warm). */
  warmth: number;
}

export const DEFAULT_TONE: ToneSettings = {
  exposure: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
};

export interface TonePreset {
  id: string;
  name: string;
  tone: ToneSettings;
}

export const TONE_PRESETS: TonePreset[] = [
  { id: "natural", name: "Natural", tone: { ...DEFAULT_TONE } },
  { id: "bw", name: "Editorial B&W", tone: { exposure: 102, contrast: 118, saturation: 0, warmth: 0 } },
  { id: "high-contrast", name: "High-Contrast", tone: { exposure: 105, contrast: 135, saturation: 115, warmth: 0 } },
  { id: "warm-film", name: "Warm Film", tone: { exposure: 104, contrast: 108, saturation: 92, warmth: 28 } },
];

export function toneEquals(a: ToneSettings, b: ToneSettings): boolean {
  return (
    a.exposure === b.exposure &&
    a.contrast === b.contrast &&
    a.saturation === b.saturation &&
    a.warmth === b.warmth
  );
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

export type ExportFormat = "PNG" | "WebP" | "JPEG";
export type BackendLabel = "WebGPU" | "WASM";

export const EXPORT_FORMATS: ExportFormat[] = ["PNG", "WebP", "JPEG"];

export const EXPORT_MIME: Record<ExportFormat, string> = {
  PNG: "image/png",
  WebP: "image/webp",
  JPEG: "image/jpeg",
};

export function extensionFor(format: ExportFormat): string {
  return format.toLowerCase();
}

/* ------------------------------------------------------------------ */
/* Telemetry / processing state                                        */
/* ------------------------------------------------------------------ */

export interface ImageTelemetry {
  width: number;
  height: number;
  originalBytes: number;
  inferenceMs: number | null;
  backend: BackendLabel | null;
  fileName: string;
}

export type StageStatus = "empty" | "processing" | "ready" | "error";

export interface ProgressInfo {
  phase: "download" | "inference";
  label: string;
  /** 0–1 while downloading, null when indeterminate (inference). */
  ratio: number | null;
}
