"use client";
import { useEffect, useState } from "react";
import type { LeaderboardPage } from "@/lib/leaderboard";

type Data = LeaderboardPage & { seasons: string[] };

/** "2026-12" → "December 2026" */
function seasonName(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** The monthly season leaderboard. Each month is its own competition. */
export function LeaderboardTable({ leagueId }: { leagueId?: string }) {
  const [season, setSeason] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams({ page: String(page), ...(season ? { season } : {}), ...(leagueId ? { leagueId } : {}) });
    setData(null);
    fetch(`/api/leaderboard?${q}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setError((await r.json()).error?.message ?? "Could not load")))
      .catch(() => setError("Could not load"));
  }, [season, page, leagueId]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const meOutside = data?.me && !data.rows.some((r) => r.userId === data.me!.userId);
  const options = data ? [...new Set([data.periodKey, ...data.seasons])].sort().reverse() : [];

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-panel px-4 py-3">
        <div>
          <div className="text-xs uppercase tracking-widest text-muted">{data?.current === false ? "Final standings" : "Season in progress"}</div>
          <div className="font-display text-xl">{data ? seasonName(data.periodKey) : "…"}</div>
        </div>
        {options.length > 1 && (
          <label className="text-xs text-muted">
            <span className="sr-only">Season</span>
            <select
              className="rounded-xl border border-line bg-ink px-2 py-2 text-sm text-text"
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
      {error && <p role="alert" className="text-miss">{error}</p>}
      {!data && !error && <p className="text-muted">Loading…</p>}
      {data && data.rows.length === 0 && (
        <p className="rounded-2xl border border-line bg-panel p-6 text-center text-muted">No settled picks yet this season.</p>
      )}
      {data && data.rows.length > 0 && (
        <table className="w-full text-sm">
          <caption className="sr-only">Leaderboard for {seasonName(data.periodKey)}</caption>
          <thead>
            <tr className="text-left text-xs uppercase tracking-widest text-muted">
              <th scope="col" className="w-12 py-2">#</th>
              <th scope="col">Player</th>
              <th scope="col" className="text-right">Points</th>
              {data.current && <th scope="col" className="w-14 text-right">Tier</th>}
            </tr>
          </thead>
          <tbody>
            {[...data.rows, ...(meOutside && data.me ? [data.me] : [])].map((r, i) => {
              const mine = r.userId === data.me?.userId;
              const pinned = meOutside && i === data.rows.length;
              return (
                <tr key={r.userId} className={`${pinned ? "border-t-2 border-accent" : "border-t border-line"} ${mine ? "bg-accent/10" : ""}`}>
                  <td className="py-3 tabular">{r.rank}</td>
                  <td className="truncate font-semibold">
                    {r.displayName}
                    {pinned ? " (you)" : ""}
                  </td>
                  <td className="text-right tabular">{r.points.toLocaleString()}</td>
                  {data.current && <td className="text-right tabular">{r.tier}x</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {data && pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-xl border border-line px-4 py-2 disabled:opacity-40">
            Previous
          </button>
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-xl border border-line px-4 py-2 disabled:opacity-40">
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
