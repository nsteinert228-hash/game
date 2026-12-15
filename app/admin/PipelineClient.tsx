"use client";
import { useCallback, useEffect, useState } from "react";
import { api, btn, btnDanger, btnPrimary, fmtTime, input } from "@/components/admin/api";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Status = any;

export function PipelineClient() {
  const [s, setS] = useState<Status | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");

  const load = useCallback(() => api<Status>("/api/admin/pipeline").then(setS).catch((e) => setMsg(e.message)), []);
  useEffect(() => {
    void load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  async function act(body: unknown, label: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<any>("/api/admin/pipeline", { method: "PATCH", body });
      setMsg(`${label}: ${JSON.stringify(r.result?.status ?? r.result ?? "ok")}`);
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!s) return <p className="text-muted">{msg ?? "Loading…"}</p>;
  const live = s.cards.find((c: any) => c.status !== "void");
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl">Pipeline · {s.gameDay}</h1>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${s.pause.paused ? "bg-warn/20 text-warn" : "bg-hit/20 text-hit"}`}>
          {s.pause.paused ? `PAUSED (${s.pause.scope})` : "AUTOMATION ON"}
        </span>
      </header>
      {msg && <p role="status" className="rounded-lg bg-panel px-3 py-2 text-sm">{msg}</p>}

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">Today&apos;s card</h2>
        {live ? (
          <div className="text-sm">
            <a href={`/admin/cards/${live.id}`} className="text-accent-strong underline">
              {live.playerName} · {live.statType} · {live.awayTeam} @ {live.homeTeam}
            </a>
            <div className="text-muted">
              {live.status} · starts {fmtTime(live.startsAt)} · {live.stops.length} stops ({live.stops.map((x: any) => `${x.multiplier}x ${x.line}`).join(", ")})
            </div>
          </div>
        ) : (
          <p className="text-sm text-warn">No live card yet.</p>
        )}
        {s.cards.filter((c: any) => c.status === "void").map((c: any) => (
          <div key={c.id} className="mt-1 text-xs text-muted">
            Void: <a href={`/admin/cards/${c.id}`} className="underline">{c.playerName}</a> ({c.voidReason})
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">Automation</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input className={input} placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
          {s.pauses.some((p: any) => p.scope === "global") ? (
            <button className={btnPrimary} disabled={busy} onClick={() => act({ pause: { scope: "global", paused: false } }, "Resumed")}>Resume all</button>
          ) : (
            <button className={btnDanger} disabled={busy} onClick={() => act({ pause: { scope: "global", paused: true, reason } }, "Paused")}>Pause all</button>
          )}
          {s.pauses.some((p: any) => p.scope === s.gameDay) ? (
            <button className={btn} disabled={busy} onClick={() => act({ pause: { scope: s.gameDay, paused: false } }, "Resumed today")}>Resume today</button>
          ) : (
            <button className={btn} disabled={busy} onClick={() => act({ pause: { scope: s.gameDay, paused: true, reason } }, "Paused today")}>Pause today only</button>
          )}
        </div>
        {s.pause.reason && <p className="mt-2 text-sm text-warn">Paused: {s.pause.reason}</p>}
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-muted">
              <th className="py-1">Job</th>
              <th>Last run</th>
              <th>Outcome</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {s.jobs.map((j: any) => (
              <tr key={j.job} className="border-t border-line">
                <td className="py-1.5 font-mono text-xs">{j.job}</td>
                <td>{fmtTime(j.lastRun?.startedAt)}</td>
                <td className={j.lastRun?.outcome === "failed" ? "text-miss" : ""} title={j.lastRun?.error ?? ""}>
                  {j.lastRun?.outcome ?? "never"}
                </td>
                <td className="text-right">
                  <button className={btn} disabled={busy} onClick={() => act({ run: j.job }, `Ran ${j.job}`)}>Run now</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">Selection trace {s.trace ? `(${s.trace.tier}, ran ${fmtTime(s.trace.ranAt)})` : ""}</h2>
        {!s.trace && <p className="text-sm text-muted">No generation run yet today.</p>}
        <ol className="space-y-2 text-sm">
          {s.trace?.candidates?.map((c: any) => (
            <li key={c.gameId} className={`rounded-lg border p-2 ${s.trace.chosen?.gameId === c.gameId ? "border-accent" : "border-line"}`}>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-semibold">{c.league} · {c.matchup}</span>
                <span className="text-muted">{fmtTime(c.startsAt)} · score {c.score?.total?.toFixed?.(2)}</span>
              </div>
              <div className="text-xs text-muted">
                {Object.entries(c.score ?? {}).filter(([k]) => k !== "total").map(([k, v]) => `${k} ${(v as number).toFixed(2)}`).join(" · ")}
              </div>
              {c.rejected && <div className="text-xs text-warn">{c.rejected}</div>}
              {c.attempts?.map((a: any, i: number) => (
                <div key={i} className="text-xs">
                  {a.playerName}{a.stat ? ` (${a.stat}${a.stops ? `, ${a.stops} stops` : ""})` : ""}:{" "}
                  {a.failedChecks.length ? <span className="text-miss">{a.failedChecks.join("; ")}</span> : <span className="text-hit">passed</span>}
                </div>
              ))}
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-line bg-panel p-4">
          <h2 className="mb-2 font-semibold">Alerts</h2>
          {s.alerts.length === 0 && <p className="text-sm text-muted">None.</p>}
          <ul className="space-y-1 text-sm">
            {s.alerts.map((a: any) => (
              <li key={a.id}>
                <span className="text-muted">{fmtTime(a.createdAt)}</span> <span className="font-mono text-xs">{a.kind}</span> {a.message}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-line bg-panel p-4">
          <h2 className="mb-2 font-semibold">Providers</h2>
          {s.providerHealth.length === 0 && <p className="text-sm text-muted">No calls recorded.</p>}
          <ul className="space-y-1 text-sm">
            {s.providerHealth.map((h: any) => (
              <li key={h.provider}>
                {h.provider}: last ok {fmtTime(h.lastSuccessAt)}
                {h.firstErrorAt && <span className="text-miss"> · failing since {fmtTime(h.firstErrorAt)} ({h.lastError})</span>}
              </li>
            ))}
          </ul>
          <h2 className="mb-1 mt-4 font-semibold">Pins</h2>
          {s.pins.length === 0 && <p className="text-sm text-muted">None.</p>}
          {s.pins.map((p: any) => (
            <div key={p.id} className="flex items-center justify-between text-sm">
              <span>{p.gameDay}: {p.sport} game {p.externalGameId}, player {p.externalPlayerId}, {p.statType}</span>
              <button className={btn} onClick={() => api(`/api/admin/pins?gameDay=${p.gameDay}`, { method: "DELETE" }).then(load)}>Remove</button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
