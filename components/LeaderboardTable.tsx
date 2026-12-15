"use client";
import { useEffect, useState } from "react";
import type { LeaderboardPage } from "@/lib/leaderboard";

type Data = LeaderboardPage & { seasons: string[] };

/** "2026-12" → "December 2026" */
function seasonName(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** The one public leaderboard. Each month is its own season. */
export function LeaderboardTable() {
  const [season, setSeason] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams({ page: String(page), ...(season ? { season } : {}) });
    setData(null);
    fetch(`/api/leaderboard?${q}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setError((await r.json()).error?.message ?? "Could not load")))
      .catch(() => setError("Could not load"));
  }, [season, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const meOutside = data?.me && !data.rows.some((r) => r.userId === data.me!.userId);
  const options = data ? [...new Set([data.periodKey, ...data.seasons])].sort().reverse() : [];

  return (
    <div>
      <div className="court-board flex items-end justify-between gap-3 rounded-2xl p-4">
        <div>
          <div className="eyebrow">{data?.current === false ? "Final standings" : "Season in progress"}</div>
          <div className="mt-1 font-display text-2xl font-semibold tracking-[-0.02em]">{data ? seasonName(data.periodKey) : "…"}</div>
        </div>
        {options.length > 1 && (
          <label>
            <span className="sr-only">Season</span>
            <select
              className="field !w-auto !py-2 text-sm"
              value={data?.periodKey}
              onChange={(e) => {
                setSeason(e.target.value);
                setPage(1);
              }}
            >
              {options.map((k) => (
                <option key={k} value={k}>
                  {seasonName(k)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {error && <p role="alert" className="mt-4 text-miss">{error}</p>}
      {!data && !error && <p className="mt-6 text-muted">Loading…</p>}
      {data && data.rows.length === 0 && <p className="py-14 text-center text-muted">No settled picks yet this season.</p>}
      {data && data.rows.length > 0 && (
        <table className="w-full">
          <caption className="sr-only">Leaderboard for {seasonName(data.periodKey)}</caption>
          <thead>
            <tr className="text-left">
              <th scope="col" className="eyebrow w-10 py-3">#</th>
              <th scope="col" className="eyebrow">Player</th>
              {data.current && <th scope="col" className="eyebrow w-14 text-right">Tier</th>}
              <th scope="col" className="eyebrow w-24 text-right">Points</th>
            </tr>
          </thead>
          <tbody>
            {[...data.rows, ...(meOutside && data.me ? [data.me] : [])].map((r, i) => {
              const mine = r.userId === data.me?.userId;
              const pinned = meOutside && i === data.rows.length;
              return (
                <tr key={r.userId} className={`${pinned ? "border-t-2 border-text" : "border-t border-line"} ${mine ? "bg-panel-2 font-semibold" : ""}`}>
                  <td className="py-3.5 text-muted tabular">{r.rank}</td>
                  <td className="max-w-0 truncate">
                    {mine && <span aria-hidden="true" className="mr-2 inline-block h-2 w-2 rounded-full bg-accent align-middle" />}
                    {r.displayName}
                    {mine ? <span className="font-normal text-muted"> (you)</span> : ""}
                  </td>
                  {data.current && <td className="text-right text-muted tabular">{r.tier}x</td>}
                  <td className="text-right font-display text-lg font-semibold tabular">{r.points.toLocaleString("en-US")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {data && pages > 1 && (
        <nav aria-label="Pages" className="mt-5 flex items-center justify-between text-sm">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="btn btn-line !min-h-10 !px-4">
            Previous
          </button>
          <span className="text-muted tabular">
            Page {page} of {pages}
          </span>
          <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="btn btn-line !min-h-10 !px-4">
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
