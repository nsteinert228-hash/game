"use client";
import { useEffect, useState } from "react";
import { tierFor } from "@/lib/scoring";

interface Item {
  pickId: string;
  gameDay: string;
  playerName: string;
  matchup: string;
  stat: string;
  line: number;
  multiplier: number;
  finalStatValue: number | null;
  cardStatus: string;
  result: "pending" | "hit" | "miss" | "void";
  points: number | null;
  streakStepsAfter: number | null;
}

const BADGE: Record<Item["result"], string> = {
  hit: "bg-hit/20 text-hit",
  miss: "bg-miss/20 text-miss",
  void: "bg-warn/20 text-warn",
  pending: "bg-panel-2 text-muted",
};

export function HistoryClient() {
  const [items, setItems] = useState<Item[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    fetch(`/api/me/history?page=${page}`)
      .then((r) => r.json())
      .then((j) => {
        setItems((prev) => (page === 1 ? j.items : [...prev, ...j.items]));
        setTotal(j.total);
      });
  }, [page]);

  return (
    <div className="mt-4">
      <h1 className="mb-4 font-display text-3xl">History</h1>
      {total === 0 && <p className="text-muted">No picks yet. Today&apos;s card is waiting.</p>}
      <ol className="space-y-2">
        {items.map((it) => (
          <li key={it.pickId} className="rounded-2xl border border-line bg-panel p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs text-muted">{it.gameDay}</div>
                <div className="truncate font-semibold">{it.playerName}</div>
                <div className="text-sm text-muted">
                  Over {it.line} {it.stat} · <span className="text-text">{it.multiplier}x</span>
                  {it.finalStatValue != null && ` · final ${it.finalStatValue}`}
                </div>
              </div>
              <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold uppercase ${BADGE[it.result]}`}>{it.result}</span>
            </div>
            {it.result !== "pending" && (
              <div className="mt-2 flex justify-between text-sm text-muted">
                <span>{it.points != null ? `+${it.points} pts` : ""}</span>
                <span>{it.streakStepsAfter != null ? `Streak after: ${it.streakStepsAfter} steps (${tierFor(it.streakStepsAfter)}x)` : ""}</span>
              </div>
            )}
            {(it.result === "hit" || it.result === "miss") && (
              <a href={`/share/${it.pickId}`} className="mt-2 inline-block text-sm text-accent">Share</a>
            )}
          </li>
        ))}
      </ol>
      {total != null && items.length < total && (
        <button onClick={() => setPage(page + 1)} className="mt-4 w-full rounded-xl border border-line py-3">Load more</button>
      )}
    </div>
  );
}
