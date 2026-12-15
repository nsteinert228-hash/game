"use client";
import { useEffect, useState } from "react";
import { api } from "@/components/admin/api";

/* eslint-disable @typescript-eslint/no-explicit-any */
const pct = (v: number | null) => (v == null ? "–" : `${(Number(v) * 100).toFixed(1)}%`);

export default function ReportPage() {
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    api<any>("/api/admin/report").then(setD);
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl">Line calibration</h1>
      <p className="text-sm text-muted">Actual hit rate per stop against the target probability, by line source. Use this to judge whether stops land near their targets.</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase text-muted"><th className="py-1">Stop</th><th>Source</th><th className="text-right">Cards</th><th className="text-right">Hit rate</th><th className="text-right">Target</th><th className="text-right">Avg fair p</th></tr>
        </thead>
        <tbody>
          {d?.hitRates.map((r: any) => (
            <tr key={`${r.multiplier}-${r.source}`} className="border-t border-line">
              <td className="py-1.5">{r.multiplier}x</td><td>{r.source}</td><td className="text-right">{r.n}</td><td className="text-right">{pct(r.rate)}</td><td className="text-right">{pct(r.target)}</td><td className="text-right">{pct(r.avgFair)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {d?.hitRates.length === 0 && <p className="text-muted">No settled cards yet.</p>}
      <h2 className="font-semibold">Line depth by sport</h2>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase text-muted"><th className="py-1">Sport</th><th className="text-right">Cards</th><th className="text-right">Avg feed lines</th><th className="text-right">Avg stops</th></tr></thead>
        <tbody>
          {d?.lineDepth.map((r: any) => (
            <tr key={r.sport} className="border-t border-line"><td className="py-1.5">{r.sport}</td><td className="text-right">{r.cards}</td><td className="text-right">{r.avgLines == null ? "–" : Number(r.avgLines).toFixed(1)}</td><td className="text-right">{r.avgStops == null ? "–" : Number(r.avgStops).toFixed(1)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
