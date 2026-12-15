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

  if (readOnly && showShares) {
    return <div className="court-crowd" aria-label="Community distribution">
      {stops.map(s => <div key={s.id} data-active={s.id === value}>
        <strong>{s.share == null ? "–" : Math.round(100*s.share)+"%"}</strong>
        <span style={{height: Math.max(2, (s.share ?? 0)*76)}}/>
        <b>{Math.floor(s.line)+1}+</b>
        <small>{stopPoints(s.multiplier)} pts</small>
      </div>)}
    </div>;
  }
  return (
    <fieldset className="court-slider select-none" disabled={readOnly}>
      <legend className="sr-only">Choose your line</legend>
      <div className="court-track" style={{marginInline: 50/stops.length + "%"}} ref={trackRef}
        onPointerDown={e => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          pickAt(e.clientX);
        }}
        onPointerMove={e => dragging.current && pickAt(e.clientX)}
        onLostPointerCapture={()=>dragging.current=false}
        onPointerUp={()=>dragging.current=false}
        onPointerCancel={()=>dragging.current=false}>
        <div className="court-rail" aria-hidden="true">
          <div style={{width: pct(Math.max(0,idx))+"%"}}/>
          {idx >= 0 && <span className="court-ball" style={{left:pct(idx)+"%"}}/>}
        </div>
      </div>
      <div className="court-stops">
        {stops.map(s => {
          const disabled = disabledIds.includes(s.id);
          return <label key={s.id}>
            <input type="radio" name={name} value={s.id} checked={s.id === value}
              disabled={disabled || readOnly} onChange={()=>onChange?.(s.id)}
              aria-label={`Over ${s.line} ${statLabel}, worth ${stopPoints(s.multiplier)}${disabled ? " (not available today)" : ""}`} />
            <b>{stopPoints(s.multiplier)}</b>
            <span>{Math.floor(s.line)+1}+</span>
          </label>;
        })}
      </div>
    </fieldset>
  );
}
