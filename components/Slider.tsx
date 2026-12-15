"use client";
import { useRef } from "react";
import { stopPoints } from "@/config/game";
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

/**
 * Discrete, snapping line slider. Underneath it is a native radio group, so
 * arrow keys, tab order and screen readers work without extra code; pointer
 * dragging on the track snaps to the nearest enabled stop. The thumb is the ball.
 * Each stop is labelled with the points it is worth and the line to beat.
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
      <div
        ref={trackRef}
        className={`relative mx-4 h-11 touch-none ${readOnly ? "" : "cursor-pointer"}`}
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
        <div aria-hidden="true" className="absolute top-1/2 h-px w-full -translate-y-1/2 bg-line" />
        <div
          aria-hidden="true"
          className="absolute top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-text transition-[width] duration-200 ease-out"
          style={{ width: `${idx >= 0 ? pct(idx) : 0}%` }}
        />
        {stops.map((s, i) => {
          const disabled = disabledIds.includes(s.id);
          const checked = s.id === value;
          const passed = idx >= 0 && i < idx;
          return (
            <label
              key={s.id}
              className="absolute top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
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
                aria-label={`Over ${s.line} ${statLabel}, worth ${stopPoints(s.multiplier)}${disabled ? " (not available today)" : ""}`}
              />
              <span
                aria-hidden="true"
                className={`block rounded-full transition-all duration-200 ease-out peer-focus-visible:ring-2 peer-focus-visible:ring-text peer-focus-visible:ring-offset-4 peer-focus-visible:ring-offset-ink ${
                  checked
                    ? "h-8 w-8 bg-accent shadow-[0_8px_18px_-8px_var(--color-accent)]"
                    : disabled
                      ? "h-2.5 w-2.5 border border-line bg-ink"
                      : s.hit === true
                        ? "h-3 w-3 bg-hit"
                        : s.hit === false
                          ? "h-3 w-3 border border-miss bg-ink"
                          : passed
                            ? "h-3 w-3 bg-text"
                            : "h-3 w-3 border border-muted bg-ink"
                }`}
              />
            </label>
          );
        })}
      </div>

      <div className={`relative mx-4 ${showShares ? "h-14" : "h-9"}`} aria-hidden="true">
        {stops.map((s, i) => {
          const disabled = disabledIds.includes(s.id);
          return (
            <div key={s.id} className="absolute -translate-x-1/2 text-center" style={{ left: `${pct(i)}%` }}>
              <div className={`text-sm tabular ${s.id === value ? "font-bold text-text" : disabled ? "text-muted/50 line-through" : "font-medium text-text"}`}>
                {stopPoints(s.multiplier)}
              </div>
              <div className="text-[11px] text-muted tabular">&gt;{s.line}</div>
              {showShares && s.share != null && <div className="text-[11px] font-semibold tabular">{Math.round(s.share * 100)}%</div>}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
