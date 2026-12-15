"use client";
import { useRef, useState } from "react";
import type { PastGame } from "@/lib/providers/types";

type Props = {
  games: PastGame[];
  line: number;
  label: string;
  lines: number[];
  onLine?: (line: number) => void;
  threes?: boolean;
};

const average = (values: number[]) => (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1);

export function GameLog({ games, line, label, lines, onLine, threes }: Props) {
  const startY = useRef<number | null>(null);
  const [range, setRange] = useState("L10");
  const [date, setDate] = useState("");
  if (!games.length) return null;
  const venues = games.some(g => g.home != null);
  const filters = ["L5", "L10", ...(games.length > 10 ? ["L20"] : []), ...(venues ? ["Home","Away"] : [])];
  const rows = range.startsWith("L") ? games.slice(-Number(range.slice(1))) : games.filter(g => g.home === (range === "Home"));
  const ceiling = Math.max(...games.map(g => g.value), ...lines, line, 1) * 1.16;
  const hits = rows.filter(g => g.value > line).length;
  const selected = rows.find(g => g.date === date);
  const attempts = rows.flatMap(g => g.attempts == null ? [] : [g.attempts]);
  function drag(y: number, parent: HTMLElement) {
    if (!onLine || !lines.length) return;
    const rect = parent.getBoundingClientRect();
    const target = (rect.bottom - y) / rect.height * ceiling;
    onLine(lines.reduce((a,b) => Math.abs(target-a) <= Math.abs(target-b) ? a : b));
  }
  return <section className="game-log" aria-label="Recent games">
    <div className="gl-top">
      <strong aria-live="polite">{hits}/{rows.length} over {line}</strong>
      <div>{filters.map(f => <button key={f} type="button" aria-pressed={range === f}
        onClick={() => { setRange(f); setDate(""); }}>{f === "L20" && games.length < 20 ? "L" + games.length : f}</button>)}</div>
    </div>
    {rows.length ? <>
      <div className="gl-plot">
        {rows.map(g => <button key={g.date} type="button" aria-label={g.date + ", " + g.value + " " + label}
          aria-pressed={date === g.date} onClick={() => setDate(g.date === date ? "" : g.date)}>
          <span className={g.value > line ? "gl-hit" : ""} style={{ height: Math.max(1, 100*g.value/ceiling)+"%" }}>
            <b>{g.value}</b>
          </span>
        </button>)}
        <div className="gl-line" style={{ bottom: 100*line/ceiling+"%" }}>
          {onLine && <button type="button" aria-label="Drag threshold or tap for next line"
            onPointerDown={e => { startY.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              if (startY.current != null && Math.abs(e.clientY-startY.current) < 3) return;
              startY.current = null;
              drag(e.clientY, e.currentTarget.parentElement!.parentElement!);
            }}
            onClick={e => { if (!e.detail || startY.current != null) onLine(lines[(lines.indexOf(line)+1)%lines.length]); }}
            onKeyDown={e => {
              if (!["ArrowDown","ArrowUp"].includes(e.key)) return;
              e.preventDefault();
              onLine(lines[Math.max(0, Math.min(lines.length - 1, lines.indexOf(line) + (e.key === "ArrowUp" ? 1 : -1)))]);
            }}>{line} ↕</button>}
        </div>
      </div>
      <div className="gl-caption" aria-live="polite">{selected ?
        [selected.date, selected.value+" "+label, Math.round(selected.minutes)+" min", selected.attempts == null ? "" : selected.attempts+(threes?" 3PA":" FGA")].filter(Boolean).join(" · ") :
        [average(rows.map(g=>g.value))+" avg", average(rows.map(g=>g.minutes))+" min", attempts.length === rows.length ? average(attempts)+(threes?" 3PA":" FGA") : ""].filter(Boolean).join(" · ")}</div>
      <div className="gl-dates">{rows[0].date.slice(5).replace("-","/")} → {rows[rows.length-1].date.slice(5).replace("-","/")} · Tap a bar for details</div>
    </> : <p>No games in this split.</p>}
  </section>;
}
