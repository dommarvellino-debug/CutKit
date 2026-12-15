"use client";

import { useEffect, useRef, useState } from "react";
import { FileImage, ImagePlus, Scissors, ShieldCheck, Upload } from "lucide-react";

interface DropzoneOverlayProps {
  onFile: (file: File) => void;
  onLoadSample: () => void;
  /** Render the idle dropzone card (vs. only the drag overlay). */
  showIdle: boolean;
}

const ACCEPTED = ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";

/**
 * Global input surface: drag-and-drop anywhere, clipboard paste
 * (Cmd/Ctrl+V) and the idle empty-state card with file picker +
 * one-click sample. Listeners are registered on mount and cleaned up
 * on unmount; the component must only be mounted in the browser.
 */
export function DropzoneOverlay({ onFile, onLoadSample, showIdle }: DropzoneOverlayProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dragDepth = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const hasImageFile = (dt: DataTransfer | null) =>
      !!dt && Array.from(dt.types).includes("Files");

    const onDragEnter = (e: DragEvent) => {
      if (!hasImageFile(e.dataTransfer)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setIsDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (hasImageFile(e.dataTransfer)) e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasImageFile(e.dataTransfer)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setIsDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      setIsDragging(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) onFile(file);
    };
    const onPaste = (e: ClipboardEvent) => {
      const file =
        e.clipboardData?.files?.[0] ??
        Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith("image/"))
          ?.getAsFile() ??
        undefined;
      if (file) onFile(file);
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, [onFile]);

  const openPicker = () => inputRef.current?.click();

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />

      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-black/70 backdrop-blur-sm">
          <div className="mx-4 flex w-full max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-accent bg-panel px-8 py-12 text-center">
            <Upload className="text-accent" size={28} strokeWidth={1.5} />
            <p className="text-base font-semibold text-zinc-50">Release to load image</p>
            <p className="font-mono text-[11px] tracking-wide text-zinc-500 uppercase">
              PNG · JPG · WebP — processed locally
            </p>
          </div>
        </div>
      )}

      {showIdle && (
        <div className="w-full max-w-xl rounded-2xl border border-dashed border-line bg-panel/60 px-6 py-10 text-center sm:px-10">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-xl border border-line bg-panel-2">
            <Scissors className="text-accent" size={24} strokeWidth={1.5} />
          </div>
          <h1 className="mt-5 text-xl font-semibold tracking-tight text-zinc-50">
            Drop an image to cut it out
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-zinc-400">
            Background removal runs entirely on your device with an on-device
            ONNX model. Nothing is uploaded — ever.
          </p>

          <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={openPicker}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-accent px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <FileImage size={16} strokeWidth={1.5} />
              Browse files
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-line bg-panel-2 px-5 text-sm font-medium text-zinc-100 transition-colors hover:border-zinc-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ImagePlus size={16} strokeWidth={1.5} />
              Try with sample photo
            </button>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 font-mono text-[10px] tracking-[0.12em] text-zinc-500 uppercase">
            <span>Drop anywhere</span>
            <span aria-hidden="true" className="text-zinc-700">·</span>
            <span>Ctrl/⌘ + V to paste</span>
            <span aria-hidden="true" className="text-zinc-700">·</span>
            <span>PNG · JPG · WebP</span>
          </div>

          <p className="mt-4 inline-flex items-center gap-1.5 font-mono text-[10px] tracking-wide text-accent uppercase">
            <ShieldCheck size={12} strokeWidth={1.5} />
            100% on-device · no upload · no sign-up
          </p>
        </div>
      )}
    </>
  );
}
