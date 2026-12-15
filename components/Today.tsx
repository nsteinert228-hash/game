"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { GameLog } from "./GameLog";
import { regulationPace, type CardContext } from "@/lib/card-context";
import { gameConfig, rulesForCard, stopPoints } from "@/config/game";
import { previewPick } from "@/lib/scoring";
import type { CardView, MyCardState } from "@/lib/views";
import { Slider } from "./Slider";
import { PlayerPoster } from "./PlayerPoster";
import { useNow } from "./Countdown";
import { ShareButton } from "./ShareButton";
import { SeasonStatus, emptyStreak, stepsInTier, seasonMonth } from "./SeasonStatus";

interface TodayData {
  gameDay: string;
  card: CardView | null;
  me: MyCardState | null;
}

const PENDING_KEY = "but:pending-pick";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Retry transient read failures only. Never replay a pick submission.
async function readCard<T>(url: string, signal?: AbortSignal): Promise<T | undefined> {
  for (const delay of [0, 1000, 4000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (signal?.aborted) return;
    try {
      const timeout = AbortSignal.timeout(8000);
      const res = await fetch(url, { signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout, cache: "no-store" });
      if (res.ok) return await res.json();
      if (res.status < 500) return;
    } catch {
      if (signal?.aborted) return;
    }
  }
}

export function Today({ initial, initialPortrait, initialGames }: {
  initial: TodayData; initialPortrait?: CardContext["portrait"]; initialGames?: CardContext["games"];
}) {
  const [data, setData] = useState<TodayData>(initial);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"pick" | "sit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(1000);

  const card = data.card;
  const me = data.me;

  const [context, setContext] = useState<CardContext | null>(() =>
    initial.card && initialGames?.length ? { cardId: initial.card.id, games: initialGames, live: null } : null);
  const [retry, setRetry] = useState(0);
  const [contextDone, setContextDone] = useState<string>();
  const current = context?.cardId === card?.id ? context : null;
  const hasGames = Boolean(current?.games.length);
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++latest.current;
    const next = await readCard<TodayData>("/api/cards/today");
    if (id !== latest.current) return;
    if (next) setData(next);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Choose the initial selection: existing pick > pending (pre-sign-in) selection > 1x.
  // A selection is kept only while it is a stop of the card on screen: the card
  // rendered by the server can be a few seconds stale and be replaced by the
  // client's own fetch, or an admin can replace the card while the page is open.
  useEffect(() => {
    if (!card || (selected && card.stops.some((s) => s.id === selected))) return;
    let pending: { cardId: string; stopId: string } | null = null;
    try {
      pending = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");
    } catch {}
    const fromPending = pending?.cardId === card.id && card.stops.some(s => s.id === pending.stopId) ? pending.stopId : null;
    const one = card.stops.find((s) => s.multiplier === gameConfig.MAIN_MULTIPLIER)?.id ?? card.stops[0]?.id ?? null;
    if (me?.pick) setSelected(me.pick.cardStopId);
    else if (fromPending) setSelected(fromPending);
    else setSelected(one);
    if (me && fromPending) localStorage.removeItem(PENDING_KEY);
  }, [card, me, selected]);

  const lockMs = card ? new Date(card.startsAt).getTime() - now.getTime() : 0;
  const status = card ? (card.status === "open" && lockMs <= 0 ? "locked" : card.status) : null;

  useEffect(() => {
    if (status === "locked" && card?.status === "open") void refresh();
    const poll = () => { if (!document.hidden) void refresh(); };
    const timer = setInterval(poll, status === "locked" ? 30000 : 120000);
    document.addEventListener("visibilitychange", poll);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", poll); };
  }, [card?.status, status, refresh]);

  useEffect(() => {
    if (!card || card.sport !== "nba" || status === "void") return;
    if (hasGames && status !== "locked") return;
    const controller = new AbortController();
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (document.hidden || pending) return;
      clearTimeout(timer);
      pending = true;
      const next = await readCard<CardContext | null>("/api/cards/context", controller.signal);
      pending = false;
      if (controller.signal.aborted) return;
      setContextDone(card.id);
      if (next?.cardId === card.id) {
        setContext(prev => {
          const prior = prev?.cardId === card.id ? prev : null;
          return { ...next, portrait: next.portrait ?? prior?.portrait,
            games: next.games.length ? next.games : prior?.games ?? [] };
        });
      }
      if (status === "locked" || !next?.games.length || next.cardId !== card.id) {
        timer = setTimeout(poll, 30000);
      }
    };
    void poll();
    document.addEventListener("visibilitychange", poll);
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", poll); };
  }, [card?.id, card?.sport, card?.status, status, hasGames, retry]);

  const rules = rulesForCard(card?.configVersion ?? gameConfig.CONFIG_VERSION);
  const streak = me?.streak ?? emptyStreak(data.gameDay.slice(0, 7));
  const streakSteps = streak.streakSteps;
  const safeStop = card?.stops.find((s) => gameConfig.STOPS.find((c) => c.multiplier === s.multiplier)?.isSafe);
  const disabledIds = me?.eligibility.safeStopDisabled && safeStop ? [safeStop.id] : [];
  const selectedStop = card?.stops.find((s) => s.id === selected && !disabledIds.includes(s.id)) ?? null;
  const pickedStop = card?.stops.find((s) => s.id === me?.pick?.cardStopId) ?? null;
  const preview = selectedStop ? previewPick({ streakSteps }, selectedStop.multiplier, rules) : null;
  const canPlay = Boolean(me?.profileComplete);

  async function put(body: object, kind: "pick" | "sit") {
    setError(null);
    setBusy(kind);
    try {
      const res = await fetch("/api/picks", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not save that");
        if (json.error?.code === "card_locked") await refresh();
        return;
      }
      setEditing(false);
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    if (!card || !selected || !selectedStop) return;
    if (!me || !me.profileComplete) {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ cardId: card.id, stopId: selected }));
      window.location.href = me ? `/welcome?next=${encodeURIComponent("/")}` : `/signin?callbackUrl=${encodeURIComponent("/")}`;
      return;
    }
    await put({ cardId: card.id, cardStopId: selected }, "pick");
  }

  async function sitThisOut() {
    if (!card || !canPlay) return;
    await put({ cardId: card.id, sitOut: true }, "sit");
  }

  if (!card) {
    return (
      <div>
        <SeasonStatus streak={streak} className="animate-rise" />
        <section className="animate-rise py-14 text-center [animation-delay:80ms]">
          <p className="eyebrow">Today</p>
          <h1 className="mt-3 font-display text-4xl font-semibold tracking-[-0.03em]">No card today</h1>
          <p className="mx-auto mt-3 max-w-xs text-muted">There&apos;s no game on the slate. Your tier and steps stay where they are.</p>
          <a href="/history" className="btn btn-text mt-4">
            See past picks
          </a>
        </section>
      </div>
    );
  }

  const choosing = status === "open" && ((!me?.pick && !me?.satOut) || editing);
  // After the pick is made: either "your pick" or "you sat out" heads the section.
  const showPick = Boolean(me?.pick && pickedStop && (status === "open" || status === "locked"));
  const showSatOut = Boolean(me && !me.pick && status !== "void");
  const hasSummary = showPick || showSatOut;
  const tierNow = streak.tier;
  const saved = pickedStop && previewPick({ streakSteps }, pickedStop.multiplier, rules);
  const savedSteps = saved ? saved.streakStepsOnHit - streakSteps : 0;
  const live = current?.live;
  const recent = live && now.getTime() - Date.parse(live.checkedAt) < 120000 ? live : null;
  const pace = regulationPace(recent);
  const target = pickedStop ? Math.floor(pickedStop.line) + 1 : null;
  const chartStop = (choosing ? selectedStop : pickedStop) ?? card.stops.find(stop => stop.multiplier === 1);
  const available = card.stops.filter(stop => !disabledIds.includes(stop.id));

  // What a hit at the selected stop does to the steps.
  const stepsGained = preview ? preview.streakStepsOnHit - streakSteps : 0;
  const stepText = stepsGained === 0 ? "No step" : `+${plural(stepsGained, "step")}`;
  const chart = current?.games.length && chartStop && status !== "void" ? (
        <GameLog key={card.id} games={current.games} label={card.statShort} line={chartStop.line}
          threes={card.statType === "threes_made"} lines={available.map(stop => stop.line)}
          onLine={choosing ? line => setSelected(available.find(stop => stop.line === line)!.id) : undefined} />
      ) : null;
  const loadingChart = card.sport === "nba" && !hasGames && contextDone !== card.id && status !== "void";
  const historyPanel = chart ?? (card.sport !== "nba" || status === "void" ? null :
    loadingChart ? <div className="court-loading" role="status">Loading recent games…</div> :
    <div className="flex items-center justify-between gap-2 text-sm text-muted" role="status">
      Recent games unavailable
      <button type="button" className="btn btn-text" onClick={() => {
        setContextDone(undefined);
        setRetry(n => n + 1);
      }}>Retry</button>
    </div>);
  const filled = stepsInTier(streak);
  return (
    <div className="court">
      <section aria-label="Your season" className="court-season">
        <span><b data-testid="tier">{tierNow}x</b> <span data-testid="steps">{streak.stepsToNextTier == null ?
          "Top tier" : `${filled} of ${rules.STEPS_PER_TIER} steps to ${tierNow+1}x`}</span></span>
        <a href="/leaderboard">{seasonMonth(streak.season)} · <strong data-testid="season-points">{streak.totalPoints.toLocaleString("en-US")}</strong> pts</a>
      </section>
      <PlayerPoster key={card.id} card={card} portrait={current?.portrait ?? (initial.card?.id === card.id ? initialPortrait : null)} status={status!} lockMs={lockMs}/>
      {!chart && !loadingChart && card.contextLine && <p className="mt-2 text-center text-sm text-muted">{card.contextLine}</p>}

      {status === "locked" && card.sport === "nba" && (
        <section className="court-live mt-4 rounded-2xl bg-panel p-4" aria-live="polite">
          {recent ? <>
            <p className="eyebrow">{recent.final ? "Final · pending confirmation" : ["Live", recent.period ? (recent.period > 4 ? "OT" + (recent.period - 4) : "Q" + recent.period) : "", recent.clock].filter(Boolean).join(" · ")}</p>
            <p className="my-2 text-2xl font-semibold">{recent.value}{target != null && " / " + target} {card.statLabel}</p>
            {target != null && <>
              <progress className="w-full accent-accent" value={Math.min(target,recent.value)} max={target} />
              <p>{recent.value >= target ? "Over your line" : (target - recent.value) + (recent.final ? " short" : " more needed")}</p>
            </>}
            {pace != null && <p className="text-sm">On pace for {pace} {card.statLabel} in regulation</p>}
            <p className="text-xs text-muted">Provisional · Checked {new Date(recent.checkedAt).toLocaleTimeString()}</p>
          </> : <p>Locked · Waiting for a confirmed stat update</p>}
          {saved && <p className="mt-2 text-sm">A hit brings you to {(streak.totalPoints + saved.points).toLocaleString("en-US")} points and {saved.tierOnHit}x next pick.</p>}
          {me?.rankOnHit != null && <p className="text-sm text-muted">#{me.rankOnHit} on a hit if other scores stay the same.</p>}
        </section>
      )}

      {/* Settled / void result */}
      {status === "settled" && me?.pick && pickedStop && (
        <section className="animate-rise mt-4 border-t border-line pt-4 [animation-delay:120ms]" aria-live="polite">
          <p className="eyebrow">
            Final {card.finalStatValue} {card.statLabel}
          </p>
          <div className="mt-2 flex items-end justify-between gap-4">
            <p className={`font-display text-[4rem] leading-[0.9] font-semibold tracking-[-0.04em] ${me.pick.result === "hit" ? "text-hit" : "text-miss"}`} data-testid="result">
              {me.pick.result === "hit" ? "Hit" : "Miss"}
            </p>
            <p className="text-right">
              <span className="block font-display text-[2.5rem] leading-[0.9] font-semibold tracking-[-0.035em] tabular" data-testid="result-points">
                +{(me.pick.pointsAwarded ?? 0).toLocaleString("en-US")}
              </span>
              <span className="mt-1.5 block text-sm text-muted">points</span>
            </p>
          </div>
          <p className="mt-3 text-sm text-muted">
            You took over {pickedStop.line} for {stopPoints(pickedStop.multiplier)}. Your streak tier is now {streak.tier}x.
          </p>
          <ShareButton
            url={`/share/${me.pick.id}`}
            text={`${me.pick.result === "hit" ? "Hit" : "Missed"} ${card.playerName} over ${pickedStop.line} ${card.statShort} for ${stopPoints(pickedStop.multiplier)} on Ball Up Top`}
            className="mt-4 w-full"
          />
        </section>
      )}
      {status === "settled" && !me?.pick && (
        <p className="mt-4 border-t border-line pt-4">
          Final: {card.playerName} had <strong className="tabular">{card.finalStatValue}</strong> {card.statLabel}.
        </p>
      )}
      {status === "void" && (
        <section className="mt-4 border-t border-line pt-4" aria-live="polite">
          <p className="eyebrow text-warn">Void</p>
          <h2 className="mt-2 font-display text-4xl leading-none font-semibold tracking-[-0.035em]">Card void</h2>
          <p className="mt-3 text-sm text-muted">{card.voidReason ? `${cap(card.voidReason)}. ` : ""}No points, and tiers and steps are unchanged.</p>
        </section>
      )}

      <section className={choosing ? "court-choice" : "court-receipt"}>
        {choosing ? (
          <>
            <div className="court-numbers" aria-live="polite">
              <div>
                <div className="eyebrow">{card.statLabel} needed</div>
                <strong>{selectedStop ? Math.floor(selectedStop.line)+1+"+" : "–"}</strong>
              </div>
              <div>
                <div className="eyebrow">Reward at {tierNow}×</div>
                <strong data-testid="preview-points">{preview ? "+"+preview.points.toLocaleString("en-US") : "–"}</strong>
              </div>
            </div>
            {historyPanel}
            <Slider stops={card.stops} value={selectedStop?.id ?? null} onChange={setSelected} disabledIds={disabledIds} statLabel={card.statLabel} />
            {preview && <div className="court-summary">
              <div className="court-steps" aria-hidden="true">
                {Array.from({length: rules.STEPS_PER_TIER}, (_,k) =>
                  <span key={k} className={k < filled ? "earned" : k < filled + stepsGained ? "possible" : ""}/>)}
              </div>
              <strong><span data-testid="preview-steps">{stepText}</span> · {preview.tierOnHit}× next</strong>
              <span>Miss → 1×</span>
            </div>}
            {me?.eligibility.safeStopDisabled && <p className="mt-1 text-sm text-warn">{me.eligibility.reason}</p>}
            {error && (
              <p role="alert" className="mt-3 rounded-xl bg-miss/10 px-3 py-2 text-sm text-miss">
                {error}
              </p>
            )}
            <div className="court-actions">
              {editing ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setError(null);
                    setSelected(me?.pick?.cardStopId ?? selected);
                  }}
                  className="btn btn-line"
                >
                  Cancel
                </button>
              ) : (
                canPlay && (
                  <button type="button" onClick={sitThisOut} disabled={busy !== null} className="btn btn-line px-5 whitespace-nowrap">
                    {busy === "sit" ? "Saving…" : "Sit this one out"}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={submit}
                disabled={!selectedStop || busy !== null || (loaded && !card)}
                className="btn btn-solid court-submit"
              >
                {busy === "pick" ? "Saving…" : !me ? "Sign in to lock it in" : me.pick ? "Update pick" : "Lock it in"}
                {preview && <span aria-hidden="true">+{preview.points.toLocaleString("en-US")} pts →</span>}
              </button>
            </div>
            <p className="mt-2 text-center text-xs text-muted">
              A miss scores 0{streakSteps > 0 ? " and takes your steps back to 0" : ""}.{canPlay && !editing ? " Sitting out changes nothing." : ""}
            </p>
          </>
        ) : (
          <>
            {showPick && pickedStop ? (
              <div>
                <p className="eyebrow">{status === "open" ? "Your pick is in" : "Your pick"}</p>
                <p className="mt-2 font-display text-4xl leading-none font-semibold tracking-[-0.035em]">
                  Over {pickedStop.line}
                  <span className="mx-2 font-sans text-base font-normal tracking-normal text-muted">for</span>
                  {stopPoints(pickedStop.multiplier)}
                  <span className="ml-1.5 font-sans text-base font-normal tracking-normal text-muted">pts</span>
                </p>
                {status === "open" && (
                  <p className="mt-3 text-sm text-muted">
                    If it hits: +{saved!.points.toLocaleString("en-US")} points
                    {savedSteps ? " and " + plural(savedSteps, "step") : ", no step"}. You can change it until the game starts.
                  </p>
                )}
              </div>
            ) : showSatOut ? (
              <div>
                <p className="eyebrow">{status === "open" ? "Sitting this one out" : "No pick"}</p>
                <p className="mt-2 font-display text-4xl leading-none font-semibold tracking-[-0.035em]">{status === "open" ? "No pick today" : "You sat this one out"}</p>
                <p className="mt-3 text-sm text-muted">
                  No points and no step. Your tier stays at {tierNow}x{status === "open" ? ". You can still pick until the game starts." : "."}
                </p>
              </div>
            ) : null}
            {error && (
              <p role="alert" className="mt-3 rounded-xl bg-miss/10 px-3 py-2 text-sm text-miss">
                {error}
              </p>
            )}
            {status !== "open" && status !== "void" ? (
              <div className={hasSummary ? "mt-6" : ""}>
                <div className="mb-2 flex items-baseline justify-between gap-3">
                  <h2 className="eyebrow">How everyone picked</h2>
                  {card.totalPicks != null && <p className="eyebrow">{plural(card.totalPicks, "pick")}</p>}
                </div>
                {pickedStop?.share != null && <p className="mb-2 text-sm">{Math.round(pickedStop.share * 100)}% picked your line · {Math.round(card.stops.filter(stop => stop.line > pickedStop.line).reduce((sum, stop) => sum + (stop.share ?? 0), 0) * 100)}% went higher</p>}
                <Slider stops={card.stops} value={me?.pick?.cardStopId ?? null} readOnly statLabel={card.statLabel} showShares />
              </div>
            ) : status === "void" ? null : me?.pick ? (
              <div className="mt-5 flex gap-3">
                <button type="button" onClick={() => setEditing(true)} disabled={busy !== null} className="btn btn-line flex-1">
                  Change pick
                </button>
                <button type="button" onClick={sitThisOut} disabled={busy !== null} className="btn btn-line flex-1">
                  {busy === "sit" ? "Saving…" : "Sit out instead"}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setEditing(true)} className="btn btn-line mt-5 w-full">
                Make a pick
              </button>
            )}
          </>
        )}
      </section>

      {!choosing && historyPanel}

      {me && !me.profileComplete && (
        <p className="mt-6 text-center text-sm">
          <a className="underline underline-offset-4" href="/welcome?next=/">
            Finish setting up your profile
          </a>{" "}
          to make picks.
        </p>
      )}
    </div>
  );
}
