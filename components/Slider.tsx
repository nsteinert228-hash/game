"use client";
import { useRef } from "react";
import type { StopView } from "@/lib/views";

export interface SliderProps {
  stops: StopView[];
  value: string | null;
  onChange?: (id: string) => void;
  disabledIds?: string[];
  readOnly?: boolean;
  statLabel: string;
  name?: string;
  /** Show the share of picks under each stop (after lock). */
  showShares?: boolean;
}

const fmt = (m: number) => `${m}x`;

/**
 * Discrete, snapping line slider. Underneath it is a native radio group, so
 * arrow keys, tab order and screen readers work without extra code; pointer
 * dragging on the track snaps to the nearest enabled stop.
 */
export function Slider({ stops, value, onChange, disabledIds = [], readOnly, statLabel, name = "stop", showShares }: SliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const selected = stops.find((s) => s.id === value) ?? null;
  const idx = selected ? stops.indexOf(selected) : -1;
  const pct = (i: number) => (stops.length === 1 ? 50 : (i / (stops.length - 1)) * 100);

  function pickAt(clientX: number) {
    if (readOnly || !onChange || !trackRef.current) return;
    const r = trackRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    let best = -1;
    let bestD = Infinity;
    stops.forEach((s, i) => {
      if (disabledIds.includes(s.id)) return;
      const d = Math.abs(pct(i) / 100 - x);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best >= 0 && stops[best].id !== value) onChange(stops[best].id);
  }

  return (
    <fieldset className="select-none" disabled={readOnly}>
      <legend className="sr-only">Choose your line</legend>
      <div className="mb-5 flex items-end justify-between gap-3" aria-live="polite">
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-muted">Over</div>
          <div className="font-display text-5xl leading-none tabular">{selected ? selected.line : "–"}</div>
          <div className="mt-1 text-sm text-muted">{statLabel}</div>
        </div>
        <div className="text-right">
          <div className="text-xs font-semibold uppercase tracking-widest text-muted">Pays</div>
          <div className="font-display text-5xl leading-none text-accent tabular">{selected ? fmt(selected.multiplier) : "–"}</div>
        </div>
      </div>

      <div
        ref={trackRef}
        className={`relative mx-4 h-14 touch-none ${readOnly ? "" : "cursor-pointer"}`}
        onPointerDown={(e) => {
          if (readOnly) return;
          dragging.current = true;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          pickAt(e.clientX);
        }}
        onPointerMove={(e) => dragging.current && pickAt(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <div aria-hidden="true" className="absolute top-1/2 h-2 w-full -translate-y-1/2 rounded-full bg-panel-2" />
        <div
          aria-hidden="true"
          className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-gradient-to-r from-accent/40 to-accent transition-[width] duration-150"
          style={{ width: `${idx >= 0 ? pct(idx) : 0}%` }}
        />
        {stops.map((s, i) => {
          const disabled = disabledIds.includes(s.id);
          const checked = s.id === value;
          return (
            <label
              key={s.id}
              className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center"
              style={{ left: `${pct(i)}%` }}
            >
              <input
                type="radio"
                name={name}
                value={s.id}
                checked={checked}
                disabled={disabled || readOnly}
                onChange={() => onChange?.(s.id)}
                className="peer sr-only"
                aria-label={`Over ${s.line} ${statLabel}, pays ${fmt(s.multiplier)}${disabled ? " (not available today)" : ""}`}
              />
              <span
                aria-hidden="true"
                className={`block rounded-full border-2 transition-all peer-focus-visible:ring-4 peer-focus-visible:ring-accent/60 ${
                  checked
                    ? "h-9 w-9 border-accent bg-accent shadow-[0_0_24px_rgba(200,245,59,0.45)]"
                    : disabled
                      ? "h-5 w-5 border-line bg-ink opacity-40"
                      : s.hit === true
                        ? "h-5 w-5 border-hit bg-hit/30"
                        : s.hit === false
                          ? "h-5 w-5 border-miss bg-miss/20"
                          : "h-5 w-5 border-line bg-panel"
                }`}
              />
            </label>
          );
        })}
      </div>

      <div className="relative mx-4 mt-1 h-12" aria-hidden="true">
        {stops.map((s, i) => (
          <div key={s.id} className="absolute -translate-x-1/2 text-center" style={{ left: `${pct(i)}%` }}>
            <div className={`text-sm font-bold tabular ${s.id === value ? "text-accent" : disabledIds.includes(s.id) ? "text-muted/40 line-through" : "text-text"}`}>
              {fmt(s.multiplier)}
            </div>
            <div className="text-[11px] text-muted tabular">{s.line}</div>
            {showShares && s.share != null && <div className="text-[11px] font-semibold text-muted tabular">{Math.round(s.share * 100)}%</div>}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
