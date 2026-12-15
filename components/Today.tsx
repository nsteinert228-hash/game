"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { gameConfig } from "@/config/game";
import { previewPick, tierFor } from "@/lib/scoring";
import type { CardView, MyCardState } from "@/lib/views";
import { Slider } from "./Slider";
import { formatCountdown, LocalTime, useNow } from "./Countdown";
import { ShareButton } from "./ShareButton";

interface TodayData {
  gameDay: string;
  card: CardView | null;
  me: MyCardState | null;
}

const PENDING_KEY = "dp:pending-pick";
const SPORT_LABEL: Record<string, string> = { nba: "NBA", nfl: "NFL", nhl: "NHL", mlb: "MLB", soccer: "Soccer" };

export function Today({ initial }: { initial: TodayData }) {
  const [data, setData] = useState<TodayData>(initial);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(1000);

  const card = data.card;
  const me = data.me;

  const refresh = useCallback(async () => {
    const res = await fetch("/api/cards/today", { cache: "no-store", credentials: "same-origin" });
    if (res.ok) setData(await res.json());
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Choose the initial selection: existing pick > pending (pre-sign-in) selection > 1x.
  useEffect(() => {
    if (!card || selected) return;
    let pending: { cardId: string; stopId: string } | null = null;
    try {
      pending = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");
    } catch {}
    const fromPending = pending?.cardId === card.id ? pending.stopId : null;
    const one = card.stops.find((s) => s.multiplier === gameConfig.MAIN_MULTIPLIER)?.id ?? card.stops[0]?.id ?? null;
    if (me?.pick) setSelected(me.pick.cardStopId);
    else if (fromPending) setSelected(fromPending);
    else setSelected(one);
    if (me && fromPending) localStorage.removeItem(PENDING_KEY);
  }, [card, me, selected]);

  const lockMs = card ? new Date(card.startsAt).getTime() - now.getTime() : 0;
  const status = card ? (card.status === "open" && lockMs <= 0 ? "locked" : card.status) : null;

  // Refetch when the card locks so the pick distribution appears.
  useEffect(() => {
    if (card?.status === "open" && lockMs <= 0 && lockMs > -1500) void refresh();
  }, [card?.status, lockMs, refresh]);

  const safeStop = card?.stops.find((s) => gameConfig.STOPS.find((c) => c.multiplier === s.multiplier)?.isSafe);
  const disabledIds = me?.eligibility.safeStopDisabled && safeStop ? [safeStop.id] : [];
  const selectedStop = card?.stops.find((s) => s.id === selected) ?? null;
  const pickedStop = card?.stops.find((s) => s.id === me?.pick?.cardStopId) ?? null;
  const streakSteps = me?.streak.streakSteps ?? 0;
  const preview = useMemo(() => (selectedStop ? previewPick({ streakSteps }, selectedStop.multiplier) : null), [selectedStop, streakSteps]);

  async function submit() {
    if (!card || !selected) return;
    setError(null);
    if (!me) {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ cardId: card.id, stopId: selected }));
      window.location.href = `/signin?callbackUrl=${encodeURIComponent("/")}`;
      return;
    }
    if (!me.profileComplete) {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ cardId: card.id, stopId: selected }));
      window.location.href = `/welcome?next=${encodeURIComponent("/")}`;
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/picks", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cardId: card.id, cardStopId: selected }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not save your pick");
        if (json.error?.code === "card_locked") await refresh();
        return;
      }
      setEditing(false);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!card) {
    return (
      <section className="mt-10 rounded-3xl border border-line bg-panel p-8 text-center">
        <h1 className="font-display text-3xl">No card today</h1>
        <p className="mt-3 text-muted">There&apos;s no game on the slate. Your streak is safe. Come back tomorrow.</p>
        <a href="/history" className="mt-6 inline-block text-accent underline-offset-4 hover:underline">
          See past picks
        </a>
      </section>
    );
  }

  const showSlider = status === "open" && (!me?.pick || editing);

  return (
    <div className="space-y-4">
      {/* Game header */}
      <section className="rounded-3xl border border-line bg-panel p-5" aria-labelledby="card-heading">
        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-widest text-muted">
          <span>
            {SPORT_LABEL[card.sport] ?? card.sport}
            {card.league && card.league !== SPORT_LABEL[card.sport] ? ` · ${card.league}` : ""}
          </span>
          <span className={status === "open" ? "text-accent" : ""} aria-live="off">
            {status === "open" ? `Locks in ${formatCountdown(lockMs)}` : status === "locked" ? "Locked" : status === "settled" ? "Final" : "Void"}
          </span>
        </div>
        <p className="mt-2 text-sm text-muted">
          {card.awayTeam} @ {card.homeTeam} · <LocalTime iso={card.startsAt} />
        </p>
        <h1 id="card-heading" className="mt-4 font-display text-3xl leading-tight">
          {card.playerName}
        </h1>
        <p className="text-muted">
          {card.playerTeam} · <span className="text-text">{card.statLabel}</span>
        </p>
        {card.contextLine && <p className="mt-3 rounded-xl bg-panel-2 px-3 py-2 text-sm">{card.contextLine}</p>}
      </section>

      {/* Settled / void result */}
      {status === "settled" && me?.pick && pickedStop && (
        <section
          className={`rounded-3xl border p-5 ${me.pick.result === "hit" ? "border-hit/50 bg-hit/10" : "border-miss/50 bg-miss/10"}`}
          aria-live="polite"
        >
          <div className="font-display text-4xl">{me.pick.result === "hit" ? "HIT" : "MISS"}</div>
          <p className="mt-1">
            {card.playerName} finished with <strong className="tabular">{card.finalStatValue}</strong> {card.statLabel}. You took over{" "}
            {pickedStop.line} at {pickedStop.multiplier}x.
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-center">
            <div className="rounded-2xl bg-ink/40 p-3">
              <dt className="text-xs uppercase tracking-widest text-muted">Points</dt>
              <dd className="font-display text-2xl tabular">+{me.pick.pointsAwarded ?? 0}</dd>
            </div>
            <div className="rounded-2xl bg-ink/40 p-3">
              <dt className="text-xs uppercase tracking-widest text-muted">Streak tier</dt>
              <dd className="font-display text-2xl tabular">{me.streak.tier}x</dd>
            </div>
          </dl>
          <ShareButton
            url={`/share/${me.pick.id}`}
            text={`${me.pick.result === "hit" ? "Hit" : "Missed"} ${card.playerName} over ${pickedStop.line} ${card.statShort} at ${pickedStop.multiplier}x on Daily Pick`}
            className="mt-4 w-full"
          />
        </section>
      )}
      {status === "settled" && !me?.pick && (
        <p className="rounded-2xl border border-line bg-panel p-4 text-center">
          Final: {card.playerName} had <strong>{card.finalStatValue}</strong> {card.statLabel}.
        </p>
      )}
      {status === "void" && (
        <section className="rounded-3xl border border-warn/50 bg-warn/10 p-5" aria-live="polite">
          <h2 className="font-display text-2xl">Card void</h2>
          <p className="mt-1 text-sm">
            {card.voidReason ? `Reason: ${card.voidReason}. ` : ""}No points either way, and streaks are unchanged.
          </p>
        </section>
      )}

      {/* The pick */}
      <section className="rounded-3xl border border-line bg-panel p-5">
        {showSlider ? (
          <>
            <Slider stops={card.stops} value={selected} onChange={setSelected} disabledIds={disabledIds} statLabel={card.statLabel} />
            {me?.eligibility.safeStopDisabled && <p className="mt-2 rounded-xl bg-panel-2 px-3 py-2 text-sm text-warn">{me.eligibility.reason}</p>}
            {preview && selectedStop && (
              <div className="mt-4 rounded-2xl bg-ink/50 p-4 text-sm" aria-live="polite">
                <p>
                  <span className="text-muted">If you hit: </span>
                  <span className="tabular">
                    {gameConfig.BASE_POINTS} × {selectedStop.multiplier}x × your {preview.tier}x tier ={" "}
                  </span>
                  <strong className="text-accent tabular">{preview.points} points</strong>
                </p>
                <p className="mt-1 text-muted">
                  Hit:{" "}
                  {preview.streakStepsOnHit === streakSteps
                    ? "streak protected, no progress"
                    : `streak +${preview.streakStepsOnHit - streakSteps} step${preview.streakStepsOnHit - streakSteps > 1 ? "s" : ""}${preview.tierOnHit > preview.tier ? ` → ${preview.tierOnHit}x tier` : ""}`}
                  . Miss: {streakSteps > 0 ? `streak resets to ${preview.tierOnMiss}x` : "nothing lost"}.
                </p>
              </div>
            )}
            {error && (
              <p role="alert" className="mt-3 rounded-xl bg-miss/15 px-3 py-2 text-sm text-miss">
                {error}
              </p>
            )}
            <div className="mt-4 flex gap-3">
              {editing && (
                <button type="button" onClick={() => { setEditing(false); setSelected(me?.pick?.cardStopId ?? selected); }} className="rounded-2xl border border-line px-5 py-4 font-semibold">
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={submit}
                disabled={!selected || busy || (loaded && !card)}
                className="flex-1 rounded-2xl bg-accent px-5 py-4 text-lg font-bold text-accent-ink shadow-lg shadow-accent/20 transition active:scale-[0.98] disabled:opacity-50"
              >
                {busy ? "Saving…" : !me ? "Sign up to lock it in" : me.pick ? "Update pick" : "Submit pick"}
              </button>
            </div>
          </>
        ) : (
          <>
            {me?.pick && pickedStop ? (
              <div className="mb-4">
                <div className="text-xs font-semibold uppercase tracking-widest text-muted">{status === "open" ? "Your pick is in" : "Your pick"}</div>
                <div className="mt-1 font-display text-2xl">
                  Over {pickedStop.line} <span className="text-accent">· {pickedStop.multiplier}x</span>
                </div>
                {status === "open" && (
                  <p className="mt-1 text-sm text-muted">
                    If it hits: +{previewPick({ streakSteps }, pickedStop.multiplier).points} points. You can change it until lock.
                  </p>
                )}
              </div>
            ) : status !== "open" ? (
              <p className="mb-4 text-muted">You didn&apos;t pick this card. Your streak is unchanged.</p>
            ) : null}
            {status !== "open" ? (
              <>
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">
                  How everyone picked{card.totalPicks != null ? ` · ${card.totalPicks} pick${card.totalPicks === 1 ? "" : "s"}` : ""}
                </h2>
                <Slider stops={card.stops} value={me?.pick?.cardStopId ?? null} readOnly statLabel={card.statLabel} showShares />
              </>
            ) : (
              <button type="button" onClick={() => setEditing(true)} className="w-full rounded-2xl border border-line px-5 py-4 font-semibold hover:bg-panel-2">
                Change pick
              </button>
            )}
          </>
        )}
      </section>

      {me && (
        <p className="text-center text-sm text-muted">
          Your streak tier: <strong className="text-text">{tierFor(streakSteps)}x</strong>
          {me.streak.stepsToNextTier != null && ` · ${me.streak.stepsToNextTier} step${me.streak.stepsToNextTier === 1 ? "" : "s"} to ${tierFor(streakSteps) + 1}x`}
          {" · "}
          {me.streak.totalPoints.toLocaleString()} pts this season
        </p>
      )}
      {me && !me.profileComplete && (
        <p className="text-center text-sm">
          <a className="text-accent underline" href="/welcome?next=/">
            Finish setting up your profile
          </a>{" "}
          to make picks.
        </p>
      )}
    </div>
  );
}
