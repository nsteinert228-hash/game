"use client";
import { useEffect, useState } from "react";
import type { LeaderboardPage } from "@/lib/leaderboard";

// Seasons are calendar months.
const seasonLabel = () => new Date().toLocaleString("en-US", { month: "long", timeZone: "America/New_York" }) + " Season";
const TABS = [
  { id: "week", label: "This Week" },
  { id: "season", label: seasonLabel() },
  { id: "all", label: "All Time" },
] as const;

export function LeaderboardTable({ leagueId }: { leagueId?: string }) {
  const [period, setPeriod] = useState<(typeof TABS)[number]["id"]>("week");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<LeaderboardPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams({ period, page: String(page), ...(leagueId ? { leagueId } : {}) });
    setData(null);
    fetch(`/api/leaderboard?${q}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setError((await r.json()).error?.message ?? "Could not load")))
      .catch(() => setError("Could not load"));
  }, [period, page, leagueId]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const meOutside = data?.me && !data.rows.some((r) => r.userId === data.me!.userId);

  return (
    <div>
      <div role="tablist" aria-label="Period" className="mb-4 grid grid-cols-3 gap-1 rounded-2xl bg-panel p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={period === t.id}
            onClick={() => {
              setPeriod(t.id);
              setPage(1);
            }}
            className={`rounded-xl px-2 py-2 text-xs font-semibold ${period === t.id ? "bg-accent text-accent-ink" : "text-muted"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-miss">{error}</p>}
      {!data && !error && <p className="text-muted">Loading…</p>}
      {data && data.rows.length === 0 && <p className="rounded-2xl border border-line bg-panel p-6 text-center text-muted">No settled picks yet this period.</p>}
      {data && data.rows.length > 0 && (
        <table className="w-full text-sm">
          <caption className="sr-only">Leaderboard {period}</caption>
          <thead>
            <tr className="text-left text-xs uppercase tracking-widest text-muted">
              <th scope="col" className="w-12 py-2">#</th>
              <th scope="col">Player</th>
              <th scope="col" className="text-right">Points</th>
              <th scope="col" className="w-14 text-right">Tier</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.userId} className={`border-t border-line ${r.userId === data.me?.userId ? "bg-accent/10" : ""}`}>
                <td className="py-3 tabular">{r.rank}</td>
                <td className="truncate font-semibold">{r.displayName}</td>
                <td className="text-right tabular">{r.points.toLocaleString()}</td>
                <td className="text-right tabular">{r.tier}x</td>
              </tr>
            ))}
            {meOutside && data.me && (
              <tr className="border-t-2 border-accent bg-accent/10">
                <td className="py-3 tabular">{data.me.rank}</td>
                <td className="font-semibold">{data.me.displayName} (you)</td>
                <td className="text-right tabular">{data.me.points.toLocaleString()}</td>
                <td className="text-right tabular">{data.me.tier}x</td>
              </tr>
            )}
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
