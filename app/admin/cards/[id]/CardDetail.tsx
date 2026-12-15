"use client";
import { useCallback, useEffect, useState } from "react";
import { api, btn, btnDanger, btnPrimary, fmtTime, input } from "@/components/admin/api";
import { StopsEditor, type StopRow } from "@/components/admin/StopsEditor";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function CardDetail({ id }: { id: string }) {
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [context, setContext] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [value, setValue] = useState("");
  const [fetched, setFetched] = useState<any>(null);
  const [preview, setPreview] = useState<any>(null);
  const [stops, setStops] = useState<StopRow[]>([]);

  const load = useCallback(async () => {
    const r = await api<any>(`/api/admin/cards/${id}`);
    setD(r);
    setContext(r.card.contextLine ?? "");
    setStops(r.card.stops.map((s: any) => ({ multiplier: s.multiplier, line: s.line, source: s.source, fairProbability: s.fairProbability })));
  }, [id]);
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const patch = (body: unknown) => api(`/api/admin/cards/${id}`, { method: "PATCH", body });
  const settle = (body: unknown) => api<any>(`/api/admin/cards/${id}/settle`, { body });

  if (!d) return <p className="text-muted">{msg ?? "Loading…"}</p>;
  const c = d.card;
  const started = new Date(c.startsAt) <= new Date();
  const canSettle = c.status === "locked" || c.status === "settled" || (c.status === "open" && started);
  return (
    <div className="space-y-5">
      <header>
        <a href="/admin/cards" className="text-sm text-muted">‹ Cards</a>
        <h1 className="font-display text-2xl">
          {c.playerName} · {c.statType}
        </h1>
        <p className="text-sm text-muted">
          {c.gameDay} · {c.league ?? c.sport} · {c.awayTeam} @ {c.homeTeam} · starts {fmtTime(c.startsAt)} · <strong className="text-text">{c.status}</strong>
          {c.heldAt && <span className="text-warn"> · held since {fmtTime(c.heldAt)}</span>} · {c._count.picks} {c._count.picks === 1 ? "pick" : "picks"}
          {c.externalGameId && <> · game {c.externalGameId} · player {c.externalPlayerId}</>}
        </p>
        {c.voidReason && <p className="text-sm text-warn">Void: {c.voidReason}</p>}
        {c.finalStatValue != null && <p className="text-sm">Final stat: <strong>{c.finalStatValue}</strong> (settled {fmtTime(c.settledAt)})</p>}
      </header>
      {msg && <p role="status" className="rounded-lg bg-panel px-3 py-2 text-sm">{msg}</p>}

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">Stops</h2>
        {c.status === "draft" ? (
          <>
            <StopsEditor stops={stops} onChange={setStops} />
            <div className="mt-2 flex flex-wrap gap-2">
              <button className={btn} disabled={busy || !c.externalGameId} onClick={() => run(() => api(`/api/admin/cards/${id}/lines`, { body: { source: "feed" } }), "Lines fetched from feed")}>
                Fetch lines from feed
              </button>
              <button className={btn} disabled={busy} onClick={() => run(() => api(`/api/admin/cards/${id}/lines`, { body: { source: "manual", stops } }), "Lines saved")}>
                Save typed lines
              </button>
              <button className={btnPrimary} disabled={busy} onClick={() => run(() => patch({ action: "publish" }), "Published")}>
                Publish
              </button>
            </div>
          </>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-muted"><th className="py-1">Stop</th><th>Line</th><th>Fair p</th><th>Target</th><th>Source</th><th>Outcome</th></tr>
            </thead>
            <tbody>
              {c.stops.map((s: any) => (
                <tr key={s.id} className="border-t border-line">
                  <td className="py-1.5">{s.multiplier}x</td>
                  <td>Over {s.line}</td>
                  <td>{s.fairProbability != null ? `${(s.fairProbability * 100).toFixed(1)}%` : "–"}</td>
                  <td>{s.targetProbability != null ? `${(s.targetProbability * 100).toFixed(1)}%` : "–"}</td>
                  <td>{s.source}</td>
                  <td>{s.outcome ? (s.outcome.hit ? "hit" : "miss") : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {c.status !== "void" && (
        <section className="rounded-2xl border border-line bg-panel p-4">
          <h2 className="mb-2 font-semibold">Context line</h2>
          <div className="flex gap-2">
            <input className={`${input} flex-1`} maxLength={140} value={context} onChange={(e) => setContext(e.target.value)} />
            <button className={btn} disabled={busy} onClick={() => run(() => patch({ action: "edit_context", contextLine: context }), "Context updated")}>Save</button>
          </div>
        </section>
      )}

      {c.status === "open" && (
        <section className="rounded-2xl border border-line bg-panel p-4">
          <h2 className="mb-2 font-semibold">Replace</h2>
          <p className="mb-2 text-sm text-muted">Voids this card (picks void, pickers emailed) and publishes another for the same day.</p>
          <div className="flex flex-wrap gap-2">
            <button className={btn} disabled={busy || started} onClick={() => confirm("Void and auto-select a replacement?") && run(() => patch({ action: "replace", mode: "auto" }), "Replaced")}>
              Replace automatically
            </button>
            <a className={btn} href={`/admin/cards/new?replaces=${c.id}&gameDay=${c.gameDay}`}>Replace with a manual card…</a>
          </div>
        </section>
      )}

      {canSettle && (
        <section className="rounded-2xl border border-line bg-panel p-4">
          <h2 className="mb-2 font-semibold">{c.status === "settled" ? "Re-settle" : "Settle"}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button className={btn} disabled={busy || !c.externalGameId} onClick={() => run(async () => setFetched(await settle({ action: "fetch" })), "Fetched from feed")}>
              Fetch from feed
            </button>
            <label className="text-sm">
              Final value{" "}
              <input className={`${input} w-24`} type="number" min={0} step={1} value={value} onChange={(e) => setValue(e.target.value)} />
            </label>
            <button className={btn} disabled={busy || value === ""} onClick={() => run(async () => setPreview({ ...(await settle({ action: "settle", value: Number(value), dryRun: true })).preview, dryRun: true }), "Dry run computed")}>
              Dry run
            </button>
            <button className={btnPrimary} disabled={busy || value === ""} onClick={() => confirm(`Settle with ${value}?`) && run(async () => setPreview((await settle({ action: "settle", value: Number(value) })).preview), "Settled")}>
              {c.status === "settled" ? "Re-settle" : "Settle"}
            </button>
          </div>
          {fetched && <pre className="mt-2 overflow-x-auto rounded-lg bg-ink p-2 text-xs">{JSON.stringify(fetched, null, 2)}</pre>}
          {preview && (
            <div className="mt-2 text-sm">
              <strong>{preview.dryRun ? "Dry run" : "Result"}:</strong> {preview.previousStatus} → {preview.newStatus}
              {preview.finalStatValue != null && ` at ${preview.finalStatValue}`} · {preview.picksAffected} {preview.picksAffected === 1 ? "pick" : "picks"} affected (
              {Object.entries(preview.results).map(([k, v]) => `${v} ${k}`).join(", ")}){preview.changed === false && " · no change"}
              <div className="text-xs text-muted">
                {preview.stopOutcomes.map((o: any) => `${o.multiplier}x over ${o.line}: ${o.hit == null ? "–" : o.hit ? "hit" : "miss"}`).join(" · ")}
              </div>
            </div>
          )}
        </section>
      )}

      {c.status !== "void" && (
        <section className="rounded-2xl border border-miss/40 bg-panel p-4">
          <h2 className="mb-2 font-semibold">Void</h2>
          <div className="flex gap-2">
            <input className={`${input} flex-1`} placeholder="Reason (required)" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
            <button
              className={btnDanger}
              disabled={busy || voidReason.trim().length < 3}
              onClick={() =>
                confirm("Void this card? All picks become void.") &&
                run(() => (canSettle ? settle({ action: "settle", void: { reason: voidReason } }) : patch({ action: "void", reason: voidReason })), "Voided")
              }
            >
              Void card
            </button>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">Audit</h2>
        <ul className="space-y-1 text-xs">
          {d.audit.map((a: any) => (
            <li key={a.id}>
              <span className="text-muted">{fmtTime(a.createdAt)}</span> <span className="font-mono">{a.action}</span> by {a.actorId === "system" ? "system" : a.actorId.slice(0, 8)}
            </li>
          ))}
        </ul>
        {c.selectionTrace && (
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer">Selection trace</summary>
            <pre className="overflow-x-auto">{JSON.stringify(c.selectionTrace, null, 2)}</pre>
          </details>
        )}
      </section>
    </div>
  );
}
