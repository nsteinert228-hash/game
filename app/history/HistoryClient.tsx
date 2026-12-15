"use client";
import { useEffect, useState } from "react";
import { stopPoints } from "@/config/game";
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
  hit: "bg-hit/15 text-hit",
  miss: "bg-miss/15 text-miss",
  void: "bg-warn/15 text-warn",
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
    <div className="animate-rise mt-4">
      <h1 className="mb-5 font-display text-4xl font-semibold tracking-[-0.03em]">History</h1>
      {total === 0 && <p className="border-y border-line py-10 text-center text-muted">No picks yet.</p>}
      <ol className="divide-y divide-line border-y border-line empty:hidden">
        {items.map((it) => (
          <li key={it.pickId} className="py-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="eyebrow tabular">{it.gameDay}</div>
                <div className="mt-1 truncate font-display text-xl font-semibold tracking-[-0.02em]">{it.playerName}</div>
                <div className="text-sm text-muted">
                  Over {it.line} {it.stat} · <span className="text-text">worth {stopPoints(it.multiplier)}</span>
                  {it.finalStatValue != null && ` · final ${it.finalStatValue}`}
                </div>
              </div>
              <span className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold tracking-[0.1em] uppercase ${BADGE[it.result]}`}>{it.result}</span>
            </div>
            {it.result !== "pending" && (
              <div className="mt-2 flex justify-between text-sm text-muted">
                <span className="tabular">{it.points != null ? `+${it.points.toLocaleString("en-US")} pts` : ""}</span>
                <span className="tabular">{it.streakStepsAfter != null ? `Tier after: ${tierFor(it.streakStepsAfter)}x · ${it.streakStepsAfter} steps` : ""}</span>
              </div>
            )}
            {(it.result === "hit" || it.result === "miss") && (
              <a href={`/share/${it.pickId}`} className="mt-2 inline-block text-sm underline decoration-line underline-offset-4 hover:decoration-current">Share</a>
            )}
          </li>
        ))}
      </ol>
      {total != null && items.length < total && (
        <button onClick={() => setPage(page + 1)} className="btn btn-line mt-5 w-full">Load more</button>
      )}
    </div>
  );
}
