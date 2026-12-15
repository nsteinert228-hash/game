import { gameConfig, formatMultiplier } from "@/config/game";
import { pointsForHit, tierFor } from "@/lib/scoring";

export const metadata = { title: "How it works" };

function pct(p: number) {
  return `${Math.round(p * 1000) / 10}%`;
}

export default function RulesPage() {
  const c = gameConfig;
  const tiers = Array.from({ length: c.MAX_TIER }, (_, i) => i + 1);
  const ex2 = pointsForHit(2, 1);
  const exTier = tierFor(2 * gameConfig.STEPS_PER_TIER);
  const ex3t3 = pointsForHit(3, exTier);
  return (
    <article className="prose-invert mt-4 space-y-6 leading-relaxed">
      <h1 className="font-display text-3xl">How it works</h1>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">One card a day</h2>
        <p>
          Every game day there&apos;s one card: one player, one stat. Slide to choose how far over the line you think they&apos;ll go. Every
          stop is an <strong>over</strong> on a half-point line, so there are no pushes. Picks lock when the game starts, and you can change
          yours any time before then.
        </p>
        <p className="text-sm text-muted">
          A game day runs from {c.GAME_DAY_ROLLOVER_HOUR}:00 AM to {c.GAME_DAY_ROLLOVER_HOUR - 1}:59 AM Eastern the next morning.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">The stops</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-widest text-muted">
              <th scope="col" className="py-1">Multiplier</th>
              <th scope="col">Aimed at about</th>
              <th scope="col" className="text-right">Points on a hit*</th>
              <th scope="col" className="text-right">Streak</th>
            </tr>
          </thead>
          <tbody>
            {c.STOPS.map((s) => (
              <tr key={s.multiplier} className="border-t border-line">
                <td className="py-2 font-semibold">{formatMultiplier(s.multiplier)}</td>
                <td>{pct(s.targetProbability)} likely</td>
                <td className="text-right tabular">{pointsForHit(s.multiplier, 1)}</td>
                <td className="text-right">{s.isSafe ? "holds" : `+${s.streakSteps} step${s.streakSteps === 1 ? "" : "s"}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-muted">* At streak tier 1x. Lines are set so each stop is roughly that likely; a card may have fewer stops on days the lines don&apos;t support all of them.</p>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Scoring and streaks</h2>
        <p>
          A hit scores <strong>{c.BASE_POINTS} × multiplier × streak tier</strong>. A miss scores nothing.
        </p>
        <p>
          Your streak tier goes up by one for every {c.STEPS_PER_TIER} streak steps, up to {c.MAX_TIER}x. Hits at 1x or 2x add one step;
          hits at 3x, 4x or 5x add two. A hit at 0.5x scores but leaves your steps where they are. A miss resets your steps to zero.
          {c.MISSED_DAY_RESETS_STREAK ? " Skipping a day also resets your streak." : " Skipping a day, or a voided card, changes nothing."}
          {c.STREAK_RESETS_EACH_SEASON && " Every month is a new season: on the 1st, everyone's streak and points start again from zero."}
        </p>
        <ul className="grid grid-cols-5 gap-1 text-center text-xs">
          {tiers.map((t) => (
            <li key={t} className="rounded-xl bg-panel p-2">
              <div className="font-display text-lg">{t}x</div>
              <div className="text-muted">{(t - 1) * c.STEPS_PER_TIER}+ steps</div>
            </li>
          ))}
        </ul>
        <h3 className="pt-2 font-semibold">Examples</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>New player, 2x hit: {c.BASE_POINTS} × 2 × 1 = {ex2} points, and one streak step.</li>
          <li>
            With {2 * c.STEPS_PER_TIER} steps (tier {exTier}x), a 3x hit: {c.BASE_POINTS} × 3 × {exTier} = {ex3t3} points, and two
            more steps.
          </li>
          <li>Same player misses the next day: no points, and back to tier 1x.</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">The safe stop</h2>
        <p>
          0.5x is the safe stop: likely to hit, half points, and it holds your streak instead of growing it. You can use it at most{" "}
          {c.MAX_CONSECUTIVE_SAFE} days in a row. After that, pick a higher stop (or sit the day out) before it unlocks again.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Voids and corrections</h2>
        <p>
          If the player doesn&apos;t play, or the game is postponed, cancelled or suspended, the card is voided: no points, and your streak is
          untouched. If an official stat correction changes a result after settlement, we re-settle it and update everyone&apos;s scores.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Seasons, leaderboards and leagues</h2>
        <p>
          Each calendar month is a season and a competition of its own. The leaderboard ranks points scored this month; when the month
          ends its standings are final, and everyone starts the next season level with no points and a 1x streak. Past seasons stay
          viewable on the leaderboard. Create a private league and share the invite
          code to compete with friends.
        </p>
      </section>
      <p className="text-xs text-muted">Free to play. No purchase necessary. Rules version {c.CONFIG_VERSION}.</p>
    </article>
  );
}
