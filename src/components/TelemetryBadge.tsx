interface TelemetryBadgeProps {
  label: string;
  value: string;
  title?: string;
}

/** Monospace telemetry readout, e.g. `INFERENCE  1.4s · WebGPU`. */
export function TelemetryBadge({ label, value, title }: TelemetryBadgeProps) {
  return (
    <div
      title={title}
      className="flex items-baseline gap-2 rounded-md border border-line bg-panel-2 px-2.5 py-1.5"
    >
      <span className="font-mono text-[9px] font-medium tracking-[0.14em] text-zinc-500 uppercase">
        {label}
      </span>
      <span className="font-mono text-[11px] whitespace-nowrap text-zinc-100 tabular-nums">
        {value}
      </span>
    </div>
  );
}

export function formatInference(ms: number | null, backend: string | null): string {
  if (ms === null) return "—";
  const main = ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
  return backend ? `${main} · ${backend}` : main;
}
