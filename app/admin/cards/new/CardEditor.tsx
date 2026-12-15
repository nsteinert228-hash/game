"use client";
import { useState } from "react";
import { STAT_TYPES } from "@/config/game";
import { api, btn, btnPrimary, fmtTime, input } from "@/components/admin/api";
import { StopsEditor, type StopRow } from "@/components/admin/StopsEditor";

/* eslint-disable @typescript-eslint/no-explicit-any */
const SPORTS = ["nba", "nfl", "nhl", "mlb", "epl"];

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CardEditor({ replaces, initialGameDay }: { replaces: string | null; initialGameDay: string }) {
  const [f, setF] = useState<any>({
    gameDay: initialGameDay,
    sport: "nba",
    league: "",
    externalGameId: "",
    homeTeam: "",
    awayTeam: "",
    startsAt: "",
    playerName: "",
    externalPlayerId: "",
    playerTeam: "",
    statType: "points",
    contextLine: "",
  });
  const [stops, setStops] = useState<StopRow[]>([]);
  const [games, setGames] = useState<any[] | null>(null);
  const [players, setPlayers] = useState<any[] | null>(null);
  const [game, setGame] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF((x: any) => ({ ...x, [k]: v }));

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function payload() {
    return {
      ...f,
      league: f.league || null,
      externalGameId: f.externalGameId || null,
      externalPlayerId: f.externalPlayerId || null,
      contextLine: f.contextLine || null,
      startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : "",
      stops: stops.map((s) => ({ multiplier: s.multiplier, line: s.line, source: s.source ?? "manual", fairProbability: s.fairProbability ?? null })),
    };
  }

  async function save(publish: boolean) {
    await run(async () => {
      if (replaces) {
        if (!confirm("Void the current card and publish this one?")) return;
        const r = await api<any>(`/api/admin/cards/${replaces}`, { method: "PATCH", body: { action: "replace", mode: "manual", card: payload() } });
        window.location.href = `/admin/cards/${r.replacement.id}`;
        return;
      }
      const r = await api<any>("/api/admin/cards", { body: { ...payload(), publish } });
      window.location.href = `/admin/cards/${r.card.id}`;
    });
  }

  const field = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <label className="text-xs text-muted">
      {label}
      <input className={`${input} mt-1 w-full`} value={f[k]} onChange={(e) => set(k, e.target.value)} {...props} />
    </label>
  );

  const ready = f.homeTeam && f.awayTeam && f.startsAt && f.playerName && f.playerTeam && stops.length > 0;
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl">{replaces ? "Replacement card" : "New manual card"}</h1>
      {msg && <p role="alert" className="rounded-lg bg-miss/15 px-3 py-2 text-sm text-miss">{msg}</p>}

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">1. Browse the feeds (optional)</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted">
            Sport
            <select className={`${input} mt-1 block`} value={f.sport} onChange={(e) => set("sport", e.target.value)}>
              {SPORTS.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted">
            Game day
            <input type="date" className={`${input} mt-1 block`} value={f.gameDay} onChange={(e) => set("gameDay", e.target.value)} disabled={Boolean(replaces)} />
          </label>
          <button className={btn} disabled={busy} onClick={() => run(async () => { setPlayers(null); setGames((await api<any>(`/api/admin/feed?sport=${f.sport}&gameDay=${f.gameDay}`)).games); })}>
            Load games
          </button>
        </div>
        {games && games.length === 0 && <p className="mt-2 text-sm text-muted">No games.</p>}
        {games && games.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm">
            {games.map((g) => (
              <li key={g.id}>
                <button
                  className={`w-full rounded-lg border px-2 py-1 text-left ${game?.id === g.id ? "border-accent" : "border-line"}`}
                  onClick={() =>
                    run(async () => {
                      setGame(g);
                      setF((x: any) => ({ ...x, league: g.league, externalGameId: g.id, homeTeam: g.homeTeam.name, awayTeam: g.awayTeam.name, startsAt: toLocalInput(g.startsAt) }));
                      setPlayers((await api<any>(`/api/admin/feed?gameId=${encodeURIComponent(g.id)}`)).players);
                    })
                  }
                >
                  {g.awayTeam.name} @ {g.homeTeam.name} · {fmtTime(g.startsAt)} · {g.status}
                </button>
              </li>
            ))}
          </ul>
        )}
        {players && (
          <div className="mt-3">
            <h3 className="text-sm font-semibold">Players with props</h3>
            {players.length === 0 && <p className="text-sm text-muted">None posted yet.</p>}
            <ul className="mt-1 grid gap-1 text-sm sm:grid-cols-2">
              {players.map((p) =>
                p.props.map((pr: any) => (
                  <li key={`${p.playerId}-${pr.stat}`}>
                    <button
                      className={`w-full rounded-lg border px-2 py-1 text-left ${f.externalPlayerId === p.playerId && f.statType === pr.stat ? "border-accent" : "border-line"}`}
                      onClick={() => {
                        const team = game && (p.teamId === game.homeTeam.id ? game.homeTeam.name : game.awayTeam.name);
                        setF((x: any) => ({ ...x, playerName: p.name, externalPlayerId: p.playerId, playerTeam: team ?? x.playerTeam, statType: pr.stat }));
                      }}
                    >
                      {p.name} · {pr.stat} {pr.mainLine}
                    </button>
                  </li>
                )),
              )}
            </ul>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">2. Card details</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {field("awayTeam", "Away team")}
          {field("homeTeam", "Home team")}
          {field("startsAt", "Start (your local time)", { type: "datetime-local" })}
          {field("playerName", "Player")}
          {field("playerTeam", "Player's team")}
          <label className="text-xs text-muted">
            Stat
            <select className={`${input} mt-1 w-full`} value={f.statType} onChange={(e) => set("statType", e.target.value)}>
              {STAT_TYPES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          {field("league", "League label")}
          {field("externalGameId", "Feed game id (optional)")}
          {field("externalPlayerId", "Feed player id (optional)")}
        </div>
        <div className="mt-2">{field("contextLine", "Context line (optional, 140 chars)", { maxLength: 140 })}</div>
      </section>

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">3. Lines</h2>
        <StopsEditor stops={stops} onChange={setStops} />
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            className={btn}
            disabled={busy || !f.externalGameId || !f.externalPlayerId}
            onClick={() =>
              run(async () => {
                const r = await api<any>("/api/admin/lines", { body: { externalGameId: f.externalGameId, externalPlayerId: f.externalPlayerId, statType: f.statType } });
                setStops(r.stops);
                setMsg(r.problems.length ? `Check lines: ${r.problems.join("; ")}` : `Computed ${r.stops.length} stops from ${r.feedLineCount} feed lines`);
              })
            }
          >
            Fetch lines from feed
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="mb-2 font-semibold">4. Preview</h2>
        <div className="rounded-xl bg-ink p-3 text-sm">
          <div className="text-muted">{f.league || f.sport.toUpperCase()} · {f.awayTeam || "Away"} @ {f.homeTeam || "Home"} · {f.startsAt ? fmtTime(new Date(f.startsAt).toISOString()) : "start time"}</div>
          <div className="font-display text-xl">{f.playerName || "Player"} · {f.statType}</div>
          {f.contextLine && <div className="text-muted">{f.contextLine}</div>}
          <div className="mt-1">{stops.map((s) => `${s.multiplier}x over ${s.line}`).join(" · ") || "No lines"}</div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {!replaces && <button className={btn} disabled={busy || !ready} onClick={() => save(false)}>Save draft</button>}
          <button className={btnPrimary} disabled={busy || !ready} onClick={() => save(true)}>{replaces ? "Void old card and publish" : "Publish"}</button>
          {!replaces && f.externalGameId && f.externalPlayerId && (
            <button
              className={btn}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api("/api/admin/pins", { body: { gameDay: f.gameDay, sport: f.sport, externalGameId: f.externalGameId, externalPlayerId: f.externalPlayerId, statType: f.statType } });
                  setMsg(`Pinned for ${f.gameDay}: the pipeline will build this card with feed lines.`);
                })
              }
            >
              Pin for the pipeline instead
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
