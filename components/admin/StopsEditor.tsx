"use client";
import { gameConfig } from "@/config/game";
import { input } from "./api";

export interface StopRow {
  multiplier: number;
  line: number;
  source?: string;
  fairProbability?: number | null;
}

/** One row per configured stop; blank line = stop omitted. Lines must end in .5 and rise with multiplier. */
export function StopsEditor({ stops, onChange }: { stops: StopRow[]; onChange: (s: StopRow[]) => void }) {
  const byMult = new Map(stops.map((s) => [s.multiplier, s]));
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {gameConfig.STOPS.map((cfg) => {
        const s = byMult.get(cfg.multiplier);
        return (
          <label key={cfg.multiplier} className="text-xs text-muted">
            {cfg.multiplier}x <span className="opacity-70">(~{Math.round(cfg.targetProbability * 100)}%)</span>
            <input
              className={`${input} mt-1 w-full`}
              type="number"
              step={1}
              min={0.5}
              placeholder="–"
              value={s?.line ?? ""}
              onChange={(e) => {
                const rest = stops.filter((x) => x.multiplier !== cfg.multiplier);
                const v = e.target.value === "" ? null : Number(e.target.value);
                onChange(
                  (v == null ? rest : [...rest, { multiplier: cfg.multiplier, line: v, source: "manual", fairProbability: null }]).sort(
                    (a, b) => a.multiplier - b.multiplier,
                  ),
                );
              }}
            />
            {s?.source && <span className="opacity-70">{s.source}{s.fairProbability != null ? ` ${(s.fairProbability * 100).toFixed(0)}%` : ""}</span>}
          </label>
        );
      })}
    </div>
  );
}
