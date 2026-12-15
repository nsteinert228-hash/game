import { gameConfig, stopPoints } from "@/config/game";
import { pointsForHit } from "@/lib/scoring";

export const metadata = { title: "How it works" };

export default function RulesPage() {
  const c = gameConfig;
  const tiers = Array.from({ length: c.MAX_TIER }, (_, i) => i + 1);
  const safe = c.STOPS.find((s) => s.isSafe);
  const worth = c.STOPS.map((s) => stopPoints(s.multiplier));
  const stepStops = c.STOPS.filter((s) => s.streakSteps > 0).map((s) => stopPoints(s.multiplier));
  const stepRange = stepStops.length > 1 ? `${stepStops[0]} to ${stepStops[stepStops.length - 1]}` : `${stepStops[0]}`;
  const exampleStop = c.STOPS.find((s) => s.multiplier === 2) ?? c.STOPS[c.STOPS.length - 1];
  const exampleTier = Math.min(3, c.MAX_TIER);
  return (
    <article className="animate-rise mt-4 max-w-prose">
      <h1 className="font-display text-4xl font-semibold tracking-[-0.03em]">How it works</h1>

      <section className="mt-8 border-t border-line pt-6">
        <h2 className="eyebrow">The pick</h2>
        <p className="mt-3">
          Each day there is one player and one stat. Choose a line, or sit the day out. Your pick hits if the player finishes{" "}
          <strong>over</strong> the line. Picks lock when the game starts.
        </p>
      </section>

      <section className="mt-8 border-t border-line pt-6">
        <h2 className="eyebrow">Points</h2>
        <p className="mt-3 font-display text-2xl font-semibold tracking-[-0.02em]">slider points × streak tier</p>
        <p className="mt-3">
          The slider has {worth.length} stops, worth {worth.slice(0, -1).join(", ")} and {worth[worth.length - 1]} points. A stop worth more has
          a higher line. A miss scores 0.
        </p>
        <ul className="mt-4 grid grid-cols-6 gap-px overflow-hidden rounded-2xl border border-line bg-line text-center">
          {worth.map((w) => (
            <li key={w} className="bg-panel px-1 py-3 font-display text-lg font-semibold tabular">
              {w}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-muted">
          Example: a {stopPoints(exampleStop.multiplier)} pick that hits at a {exampleTier}x streak tier scores {stopPoints(exampleStop.multiplier)} ×{" "}
          {exampleTier} = {pointsForHit(exampleStop.multiplier, exampleTier)} points.
        </p>
      </section>

      <section className="mt-8 border-t border-line pt-6">
        <h2 className="eyebrow">Streak tier</h2>
        <p className="mt-3">
          Your streak tier multiplies every hit. It starts at 1x and goes up one tier for every {c.STEPS_PER_TIER} steps, to a top tier of{" "}
          {c.MAX_TIER}x.
        </p>
        <ul className="mt-4 grid grid-cols-5 gap-px overflow-hidden rounded-2xl border border-line bg-line text-center">
          {tiers.map((t) => (
            <li key={t} className="bg-panel px-1 py-3">
              <div className="font-display text-xl font-semibold tabular">{t}x</div>
              <div className="mt-0.5 text-[11px] text-muted tabular">{(t - 1) * c.STEPS_PER_TIER} steps</div>
            </li>
          ))}
        </ul>
        <dl className="mt-4 divide-y divide-line border-y border-line text-sm">
          {[
            [`Hit at ${stepRange}`, "+1 step"],
            ...(safe ? [[`Hit at ${stopPoints(safe.multiplier)}`, "Points, no step"]] : []),
            ["Sit out, or no pick", c.MISSED_DAY_RESETS_STREAK ? "Steps back to 0" : "Nothing changes"],
            ["Miss", "Steps back to 0"],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-4 py-2.5">
              <dt>{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        {safe && (
          <p className="mt-3 text-sm text-muted">
            The {stopPoints(safe.multiplier)} stop can be picked at most {c.MAX_CONSECUTIVE_SAFE} times in a row.
          </p>
        )}
      </section>

      <section className="mt-8 border-t border-line pt-6">
        <h2 className="eyebrow">Seasons</h2>
        <p className="mt-3">
          Everyone plays on one leaderboard, ranked by points.
          {c.STREAK_RESETS_EACH_SEASON && " Each calendar month is a season: on the 1st, points, steps and tiers all start again from zero."}
        </p>
      </section>

      <section className="mt-8 border-t border-line pt-6">
        <h2 className="eyebrow">Voids</h2>
        <p className="mt-3">
          If the player doesn&apos;t play, or the game is postponed or cancelled, the card is void: no points, and nothing changes. If an
          official stat correction changes a result, scores are updated.
        </p>
      </section>

      <p className="mt-8 border-t border-line pt-4 text-xs text-muted">
        Free to play. A game day runs {c.GAME_DAY_ROLLOVER_HOUR}:00 AM to {c.GAME_DAY_ROLLOVER_HOUR - 1}:59 AM Eastern. Rules version {c.CONFIG_VERSION}.
      </p>
    </article>
  );
}
