"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Brush, Check, Copy, Download, Eraser, RotateCcw } from "lucide-react";
import { formatBytes } from "@/lib/canvasProcessor";
import {
  DEFAULT_TONE,
  EDITORIAL_GRADIENTS,
  SOLID_SWATCHES,
  TONE_PRESETS,
  extensionFor,
  getGradient,
  gradientCss,
  toneEquals,
  type BrushMode,
  type ExportFormat,
  type StudioBackground,
  type ToneSettings,
  type ViewMode,
} from "@/types/studio";

export interface InspectorPanelProps {
  disabled: boolean;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  background: StudioBackground;
  onBackgroundChange: (bg: StudioBackground) => void;
  paddingPct: number;
  onPaddingChange: (value: number) => void;
  radiusPct: number;
  onRadiusChange: (value: number) => void;
  tone: ToneSettings;
  /** presetId is null when the user moved a slider manually. */
  onToneChange: (tone: ToneSettings, presetId: string | null) => void;
  brushMode: BrushMode;
  onBrushModeChange: (mode: BrushMode) => void;
  brushSizePct: number;
  onBrushSizeChange: (value: number) => void;
  brushOpacity: number;
  onBrushOpacityChange: (value: number) => void;
  hasEdits: boolean;
  onResetEdits: () => void;
  exportFormat: ExportFormat;
  onExportFormatChange: (format: ExportFormat) => void;
  quality: number;
  onQualityChange: (value: number) => void;
  estimatedBytes: number | null;
  estimatedReady: boolean;
  originalBytes: number;
  baseName: string;
  onBaseNameChange: (name: string) => void;
  onDownload: () => void;
  onCopy: () => void;
  copied: boolean;
  isExporting: boolean;
}

const VIEW_OPTIONS: { id: ViewMode; label: string }[] = [
  { id: "split", label: "Split" },
  { id: "cutout", label: "Cutout" },
  { id: "original", label: "Original" },
];

const FORMAT_OPTIONS: ExportFormat[] = ["PNG", "WebP", "JPEG"];

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-line px-4 py-4">
      <h2 className="mb-3 font-mono text-[10px] font-medium tracking-[0.18em] text-zinc-500 uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

interface SliderRowProps {
  label: string;
  display: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

function SliderRow({ label, display, min, max, step = 1, value, disabled, onChange }: SliderRowProps) {
  return (
    <label className="block">
      <span className="mb-0.5 flex items-baseline justify-between">
        <span className="text-xs text-zinc-400">{label}</span>
        <span className="font-mono text-[11px] text-zinc-100 tabular-nums">{display}</span>
      </span>
      <input
        type="range"
        className="cutkit-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function isValidHex(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex);
}

export function InspectorPanel(props: InspectorPanelProps) {
  const {
    disabled,
    viewMode,
    onViewModeChange,
    background,
    onBackgroundChange,
    paddingPct,
    onPaddingChange,
    radiusPct,
    onRadiusChange,
    tone,
    onToneChange,
    brushMode,
    onBrushModeChange,
    brushSizePct,
    onBrushSizeChange,
    brushOpacity,
    onBrushOpacityChange,
    hasEdits,
    onResetEdits,
    exportFormat,
    onExportFormatChange,
    quality,
    onQualityChange,
    estimatedBytes,
    estimatedReady,
    originalBytes,
    baseName,
    onBaseNameChange,
    onDownload,
    onCopy,
    copied,
    isExporting,
  } = props;

  const [hexDraft, setHexDraft] = useState(background.color);

  // Keep the hex field in sync when the color changes elsewhere
  // (preset swatch, color picker, new image reset…).
  useEffect(() => {
    setHexDraft(background.color);
  }, [background.color]);

  const commitHex = (raw: string) => {
    const withHash = raw.startsWith("#") ? raw : `#${raw}`;
    if (isValidHex(withHash)) {
      onBackgroundChange({ ...background, kind: "solid", color: withHash.toUpperCase() });
    } else {
      setHexDraft(background.color);
    }
  };

  const manualTone = (patch: Partial<ToneSettings>) =>
    onToneChange({ ...tone, ...patch }, null);

  const savingsPct =
    estimatedBytes !== null && originalBytes > 0
      ? Math.round(((originalBytes - estimatedBytes) / originalBytes) * 100)
      : null;

  const isCustomSolid =
    background.kind === "solid" &&
    !SOLID_SWATCHES.some((s) => s.value.toUpperCase() === background.color.toUpperCase());

  const swatchRing = (active: boolean) =>
    active
      ? "ring-2 ring-accent ring-offset-2 ring-offset-panel"
      : "ring-1 ring-line hover:ring-zinc-500";

  return (
    <fieldset disabled={disabled} className="m-0 min-w-0 border-0 p-0 disabled:opacity-50">
      {/* View mode */}
      <Section title="View">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-panel-2 p-1">
          {VIEW_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onViewModeChange(opt.id)}
              aria-pressed={viewMode === opt.id}
              className={`h-8 rounded-md text-xs font-medium transition-colors ${
                viewMode === opt.id
                  ? "bg-zinc-100 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="mt-2 font-mono text-[10px] text-zinc-600">
          HOLD SPACE — PEEK AT ORIGINAL
        </p>
      </Section>

      {/* Manual brush editing */}
      <Section title="Manual edit">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-panel-2 p-1">
          <button
            type="button"
            aria-pressed={brushMode === "off"}
            onClick={() => onBrushModeChange("off")}
            className={`h-8 rounded-md text-xs font-medium transition-colors ${
              brushMode === "off" ? "bg-zinc-100 text-zinc-950" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            Off
          </button>
          <button
            type="button"
            aria-pressed={brushMode === "erase"}
            onClick={() => onBrushModeChange("erase")}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ${
              brushMode === "erase" ? "bg-zinc-100 text-zinc-950" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Eraser size={13} strokeWidth={1.5} />
            Erase
          </button>
          <button
            type="button"
            aria-pressed={brushMode === "restore"}
            onClick={() => onBrushModeChange("restore")}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ${
              brushMode === "restore" ? "bg-zinc-100 text-zinc-950" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Brush size={13} strokeWidth={1.5} />
            Restore
          </button>
        </div>

        <div className="mt-3 space-y-2">
          <SliderRow
            label="Brush size"
            display={`${brushSizePct}%`}
            min={1}
            max={30}
            value={brushSizePct}
            disabled={brushMode === "off"}
            onChange={onBrushSizeChange}
          />
          <SliderRow
            label="Opacity"
            display={`${brushOpacity}%`}
            min={10}
            max={100}
            value={brushOpacity}
            disabled={brushMode === "off"}
            onChange={onBrushOpacityChange}
          />
        </div>

        <button
          type="button"
          disabled={!hasEdits}
          onClick={onResetEdits}
          className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-line bg-panel-2 px-3 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw size={13} strokeWidth={1.5} />
          Reset manual edits
        </button>
        <p className="mt-2 font-mono text-[10px] leading-relaxed text-zinc-600 uppercase">
          {brushMode === "off" && "Pick Erase or Restore, then paint on the image"}
          {brushMode === "erase" &&
            "Paint to remove parts of the cutout — scroll or pinch to zoom in first"}
          {brushMode === "restore" &&
            "Paint to bring the cutout back — the faint original shows what lies underneath"}
        </p>
      </Section>

      {/* Backdrop */}
      <Section title="Backdrop">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            title="Transparent"
            aria-label="Transparent background"
            aria-pressed={background.kind === "transparent"}
            onClick={() => onBackgroundChange({ ...background, kind: "transparent" })}
            className={`checkerboard-sm h-9 w-9 rounded-md ${swatchRing(background.kind === "transparent")}`}
          />
          {SOLID_SWATCHES.map((swatch) => {
            const active =
              background.kind === "solid" &&
              background.color.toUpperCase() === swatch.value.toUpperCase();
            return (
              <button
                key={swatch.value}
                type="button"
                title={swatch.name}
                aria-label={`${swatch.name} background`}
                aria-pressed={active}
                style={{ backgroundColor: swatch.value }}
                onClick={() =>
                  onBackgroundChange({ ...background, kind: "solid", color: swatch.value })
                }
                className={`h-9 w-9 rounded-md ${swatchRing(active)}`}
              />
            );
          })}
          <input
            type="color"
            aria-label="Custom background color"
            value={isValidHex(background.color) ? background.color : "#FFFFFF"}
            onChange={(e) =>
              onBackgroundChange({ ...background, kind: "solid", color: e.target.value.toUpperCase() })
            }
            className={`cutkit-color h-9 w-9 rounded-md ${swatchRing(isCustomSolid)}`}
          />
          <input
            type="text"
            aria-label="Custom hex color"
            spellCheck={false}
            value={hexDraft}
            onChange={(e) => setHexDraft(e.target.value)}
            onBlur={(e) => commitHex(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitHex((e.target as HTMLInputElement).value);
            }}
            className="h-9 w-24 min-w-0 flex-1 rounded-md border border-line bg-panel-2 px-2 font-mono text-[11px] tracking-wide text-zinc-100 uppercase placeholder:text-zinc-600 focus-visible:outline-2 focus-visible:outline-accent"
            placeholder="#RRGGBB"
          />
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {EDITORIAL_GRADIENTS.map((g) => {
            const active = background.kind === "gradient" && background.gradientId === g.id;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onBackgroundChange({ ...background, kind: "gradient", gradientId: g.id })
                }
                style={{ backgroundImage: gradientCss(g) }}
                className={`relative h-12 overflow-hidden rounded-md text-left ${swatchRing(active)}`}
              >
                <span className="absolute bottom-1 left-1.5 font-mono text-[9px] font-medium tracking-[0.1em] text-white/90 uppercase [text-shadow:0_1px_2px_rgba(0,0,0,0.55)]">
                  {g.name}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 truncate font-mono text-[10px] text-zinc-600">
          {background.kind === "transparent" && "TRANSPARENT — ALPHA CHECKER"}
          {background.kind === "solid" && `SOLID — ${background.color.toUpperCase()}`}
          {background.kind === "gradient" &&
            `GRADIENT — ${getGradient(background.gradientId).name.toUpperCase()}`}
        </p>
      </Section>

      {/* Frame */}
      <Section title="Frame">
        <div className="space-y-2">
          <SliderRow
            label="Padding / inset"
            display={`${paddingPct}%`}
            min={0}
            max={25}
            value={paddingPct}
            onChange={onPaddingChange}
          />
          <SliderRow
            label="Corner radius"
            display={`${radiusPct}%`}
            min={0}
            max={50}
            value={radiusPct}
            onChange={onRadiusChange}
          />
        </div>
      </Section>

      {/* Tone */}
      <Section title="Tone">
        <div className="mb-3 grid grid-cols-2 gap-1.5">
          {TONE_PRESETS.map((preset) => {
            const active = toneEquals(tone, preset.tone);
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => onToneChange({ ...preset.tone }, preset.id)}
                className={`h-8 rounded-md border text-xs font-medium transition-colors ${
                  active
                    ? "border-accent bg-accent/10 text-accent"
                    : "border-line bg-panel-2 text-zinc-300 hover:border-zinc-500 hover:text-zinc-50"
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          <SliderRow
            label="Exposure"
            display={`${tone.exposure}%`}
            min={50}
            max={150}
            value={tone.exposure}
            onChange={(v) => manualTone({ exposure: v })}
          />
          <SliderRow
            label="Contrast"
            display={`${tone.contrast}%`}
            min={50}
            max={150}
            value={tone.contrast}
            onChange={(v) => manualTone({ contrast: v })}
          />
          <SliderRow
            label="Saturation"
            display={`${tone.saturation}%`}
            min={0}
            max={200}
            value={tone.saturation}
            onChange={(v) => manualTone({ saturation: v })}
          />
          <SliderRow
            label="Warmth"
            display={tone.warmth > 0 ? `+${tone.warmth}` : `${tone.warmth}`}
            min={-50}
            max={50}
            value={tone.warmth}
            onChange={(v) => manualTone({ warmth: v })}
          />
        </div>
        <button
          type="button"
          onClick={() => onToneChange({ ...DEFAULT_TONE }, "natural")}
          className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-panel-2 px-3 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-50"
        >
          <RotateCcw size={13} strokeWidth={1.5} />
          Reset tone
        </button>
      </Section>

      {/* Export */}
      <Section title="Export — no paywall">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-panel-2 p-1">
          {FORMAT_OPTIONS.map((fmt) => (
            <button
              key={fmt}
              type="button"
              aria-pressed={exportFormat === fmt}
              onClick={() => onExportFormatChange(fmt)}
              className={`h-8 rounded-md font-mono text-xs font-medium transition-colors ${
                exportFormat === fmt
                  ? "bg-zinc-100 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {fmt}
            </button>
          ))}
        </div>

        <div className="mt-3">
          <SliderRow
            label="Quality"
            display={exportFormat === "PNG" ? "lossless" : `${quality}%`}
            min={10}
            max={100}
            value={quality}
            disabled={exportFormat === "PNG"}
            onChange={onQualityChange}
          />
        </div>

        <div className="mt-3 rounded-md border border-line bg-panel-2 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-zinc-400 tabular-nums">
          <div className="flex items-baseline justify-between">
            <span className="text-zinc-500">OUTPUT</span>
            <span className="text-zinc-100">
              {!estimatedReady || estimatedBytes === null
                ? "estimating…"
                : formatBytes(estimatedBytes)}
            </span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-zinc-500">VS ORIGINAL</span>
            <span>
              {savingsPct === null ? (
                "—"
              ) : savingsPct >= 0 ? (
                <span className="text-accent">-{savingsPct}%</span>
              ) : (
                <span className="text-zinc-300">+{Math.abs(savingsPct)}%</span>
              )}
            </span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-zinc-500">WATERMARK</span>
            <span className="text-accent">NONE</span>
          </div>
        </div>

        <label className="mt-3 block">
          <span className="mb-1 block text-xs text-zinc-400">File name</span>
          <span className="flex h-9 items-center overflow-hidden rounded-md border border-line bg-panel-2 focus-within:outline-2 focus-within:outline-accent">
            <input
              type="text"
              aria-label="Export file base name"
              spellCheck={false}
              value={baseName}
              onChange={(e) => onBaseNameChange(e.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono text-[11px] text-zinc-100 outline-none"
            />
            <span className="shrink-0 pr-2 font-mono text-[11px] text-zinc-500">
              -cutout.{extensionFor(exportFormat)}
            </span>
          </span>
        </label>

        <button
          type="button"
          onClick={onDownload}
          disabled={isExporting || !estimatedReady}
          className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60"
        >
          <Download size={16} strokeWidth={1.5} />
          {isExporting ? "Preparing…" : `Download ${exportFormat}`}
        </button>
        <button
          type="button"
          onClick={onCopy}
          className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-line bg-panel-2 text-sm font-medium text-zinc-100 transition-colors hover:border-zinc-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {copied ? (
            <>
              <Check size={15} strokeWidth={1.5} className="text-accent" />
              Copied to clipboard
            </>
          ) : (
            <>
              <Copy size={15} strokeWidth={1.5} />
              Copy image
            </>
          )}
        </button>
        <p className="mt-2 font-mono text-[10px] leading-relaxed text-zinc-600">
          JPEG FLATTENS ONTO THE CHOSEN BACKDROP. FULL RESOLUTION, ALWAYS.
        </p>
      </Section>

      <p className="px-4 py-4 font-mono text-[10px] leading-relaxed text-zinc-600">
        MODEL CACHED IN THIS BROWSER AFTER FIRST RUN (INDEXEDDB). NO IMAGE DATA
        EVER LEAVES THIS DEVICE.
      </p>
    </fieldset>
  );
}
