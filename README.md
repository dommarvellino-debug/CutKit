# CutKit

**A free, watermark-free background-removal studio that runs 100% in your browser.**

CutKit replaces paywalled tools like Remove.bg Pro and CloudConvert with a local-first
alternative: drag in a photo, get a full-resolution transparent cutout, restyle it, and
export PNG / WebP / JPEG — with no uploads, no accounts, and no per-image credits.

> **Status:** 🚧 Deployment planned soon — a public live demo is coming shortly.
> Until then, run it locally (see [Getting started](#getting-started)).

## Interface

![CutKit studio showing the split before/after comparison, manual erase/restore brush controls, and backdrop options](docs/screenshot.png)

## Privacy architecture — zero upload, by design

- **No backend.** CutKit is a static Next.js app. There is no server that ever receives
  your images; the only network traffic after the page loads is the one-time download of
  the ONNX model + WASM runtime (~80 MB) from the `@imgly/background-removal` CDN.
- **On-device inference.** Background removal runs with ONNX Runtime Web (WebGPU when
  available, WASM threads otherwise) directly on your machine via
  [`@imgly/background-removal`](https://www.npmjs.com/package/@imgly/background-removal)
  using the `isnet_fp16` model.
- **Cached locally.** After the first run the model is cached in your browser
  (IndexedDB / HTTP cache), so subsequent sessions work fully offline.
- **Client-only code paths.** Every ONNX/WASM/Canvas module is loaded lazily on the
  client (`"use client"` + dynamic `import()`), so nothing touches `window`,
  `OffscreenCanvas`, or WASM workers during SSR. The app sets
  `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy:
  credentialless` headers to enable cross-origin isolation (multi-threaded WASM)
  while still allowing the model CDN fetch.

## Features

- **Inputs:** drag & drop anywhere, file picker (PNG/JPG/WebP), clipboard paste
  (`Ctrl+V` / `⌘V` — paste screenshots straight in), or the bundled
  **“Try with sample photo”** button (`/public/sample.jpg`).
- **Before/after comparator:** draggable split slider, `Split / Cutout / Original`
  view modes, hold **`Space`** to peek at the original, zoom 25–300%,
  transparency checkerboard under the cutout.
- **Backdrops:** transparent, studio solid swatches (white, obsidian, zinc, signal
  red, studio blue) + custom hex picker, and three curated editorial gradients
  (Charcoal, Warm Paper, Sage). Padding/inset (0–25%) and corner-radius framing turn
  cutouts into product shots or avatars.
- **Manual brush editing:** after the AI pass, paint **Erase** to remove parts of the
  cutout yourself, or **Restore** to bring the original cutout pixels back where the
  model over-trimmed (hair, collars, stray edges). While a brush is active, the mouse
  wheel (or a trackpad pinch / `Ctrl`+scroll) zooms into the area you are editing,
  anchored at the cursor; `Shift`+scroll or a middle-drag pans when zoomed in. In
  **Restore** mode a faint ghost of the original photo (background included) is shown
  under the brush so you can see exactly which part you are bringing back — toggle it
  with the “Original ghost” button on the stage. Brush size (1–30% of the shorter
  side) and opacity are adjustable, edits apply to a full-resolution layer so they are
  included in every export, and **Reset manual edits** returns to the pure AI result.
- **Tone adjustments (non-destructive, Canvas):** exposure, contrast, saturation,
  warmth, plus one-click presets — Natural, Editorial B&W, High-Contrast, Warm Film.
- **Zero-paywall export:** full-resolution PNG (lossless alpha), WebP, and JPEG
  (alpha auto-flattened onto the chosen backdrop). Live output-size estimate with
  “vs original” savings, custom file names, one-click **Download** and
  **Copy image to clipboard**. No watermarks, ever.
- **Telemetry:** monospace readouts for resolution (`1920 × 1080`), inference time
  and backend (`1.4s · WebGPU`), and file-size deltas (`2.4 MB → 310 KB, -87%`).

## Keyboard shortcuts

| Shortcut            | Action                                  |
| ------------------- | --------------------------------------- |
| `Ctrl+V` / `⌘V`     | Paste an image from the clipboard       |
| `Space` (hold)      | Peek at the original image              |
| `←` / `→` (on slider) | Move the before/after split (`Shift` = ×5) |
| Drag                | Load an image / drag the split handle   |
| Mouse wheel         | Zoom the stage (while Erase/Restore is active), anchored at the cursor |
| Trackpad pinch / `Ctrl`+scroll | Zoom the stage in any mode |
| `Shift`+scroll / middle-drag | Pan the stage when zoomed in        |

## Tech stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript (strict)
- **Styling:** Tailwind CSS v4, Inter + JetBrains Mono, `lucide-react` icons (1.5px stroke)
- **AI:** `@imgly/background-removal` (ONNX Runtime Web / WebGPU, IndexedDB model cache)
- **Pipeline:** HTML5 Canvas 2D compositing (`src/lib/canvasProcessor.ts`) for tone,
  backdrop, framing, and encoding

## Getting started

```bash
npm install
npm run dev    # http://localhost:3000
npm run build  # production build (verified clean)
npm run start  # serve the production build
```

> First image processed in a fresh browser downloads the ~80 MB `isnet_fp16` model
> with a progress indicator; after that, everything is instant and offline-capable.

## Project structure

```text
src/
├── app/
│   ├── layout.tsx              # Dark theme, Inter + JetBrains Mono
│   ├── page.tsx                # Studio shell entry
│   └── globals.css             # Checkerboard, sliders, scrollbars
├── components/
│   ├── StudioWorkspace.tsx     # Top bar telemetry, stage, inspector, status bar
│   ├── DropzoneOverlay.tsx     # Drag & drop, Ctrl+V paste, sample loader
│   ├── SplitComparator.tsx     # Draggable before/after + zoom
│   ├── InspectorPanel.tsx      # Backdrops, tone sliders, export controls
│   └── TelemetryBadge.tsx      # Monospace resolution / inference readouts
├── lib/
│   ├── removeBg.ts             # Client-only @imgly/background-removal wrapper
│   └── canvasProcessor.ts      # Compositing, tone, framing, encoding
└── types/
    └── studio.ts               # Editor state, presets, telemetry types
public/
├── sample.jpg                  # Bundled demo portrait (works offline once cached)
└── logo.png                    # App logo (header + favicon)
docs/
└── screenshot.png              # Studio screenshot shown above
```

## License

MIT — free for personal and commercial use. No attribution required.
