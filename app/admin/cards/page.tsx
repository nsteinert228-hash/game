"use client";
import { useEffect, useState } from "react";
import { api, btn, fmtTime, input } from "@/components/admin/api";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function AdminCards() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  function load() {
    const q = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
    api<any>(`/api/admin/cards?${q}`).then(setData).catch((e) => setErr(e.message));
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl">Cards</h1>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => (e.preventDefault(), load())}>
        <label className="text-xs text-muted">From<br /><input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted">To<br /><input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button className={btn}>Filter</button>
        <a href="/admin/cards/new" className={btn}>New manual card</a>
      </form>
      {err && <p className="text-miss">{err}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase text-muted">
            <th className="py-1">Day</th>
            <th>Card</th>
            <th>Starts</th>
            <th>Status</th>
            <th className="text-right">Picks</th>
          </tr>
        </thead>
        <tbody>
          {data?.cards.map((c: any) => (
            <tr key={c.id} className="border-t border-line">
              <td className="py-2 tabular">{c.gameDay}</td>
              <td>
                <a href={`/admin/cards/${c.id}`} className="text-accent-strong underline">{c.playerName}</a>{" "}
                <span className="text-muted">{c.statType} · {c.awayTeam} @ {c.homeTeam}</span>
              </td>
              <td>{fmtTime(c.startsAt)}</td>
              <td>{c.status}{c.heldAt ? " (held)" : ""}{c.finalStatValue != null ? ` · ${c.finalStatValue}` : ""}</td>
              <td className="text-right tabular">{c._count.picks}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.cards.length === 0 && <p className="text-muted">No cards in range.</p>}
    </div>
  );
}
