import { gameConfig } from "@/config/game";

export interface SeasonStreak {
  /** Season key, "YYYY-MM". */
  season: string;
  streakSteps: number;
  tier: number;
  stepsToNextTier: number | null;
  totalPoints: number;
}

/** "2026-12" → "December" */
export function seasonMonth(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
}

/** A fresh season: tier 1x, no steps, no points. */
export function emptyStreak(season: string): SeasonStreak {
  return { season, streakSteps: 0, tier: 1, stepsToNextTier: gameConfig.STEPS_PER_TIER, totalPoints: 0 };
}

/** Steps taken inside the current tier (0 to STEPS_PER_TIER). */
export function stepsInTier(s: Pick<SeasonStreak, "streakSteps" | "tier" | "stepsToNextTier">): number {
  if (s.stepsToNextTier == null) return gameConfig.STEPS_PER_TIER;
  return Math.max(0, s.streakSteps - (s.tier - 1) * gameConfig.STEPS_PER_TIER);
}

/** The steps toward the next tier, drawn as balls. */
export function StepBalls({ filled, total = gameConfig.STEPS_PER_TIER, label }: { filled: number; total?: number; label: string }) {
  return (
    <span role="img" aria-label={label} className="inline-flex items-center gap-2">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={`${i}-${i < filled}`}
          className={`block h-[14px] w-[14px] rounded-full ${i < filled ? "animate-pop bg-accent" : "border border-muted/60"}`}
        />
      ))}
    </span>
  );
}

/**
 * The player's season at a glance: the streak tier that multiplies every hit,
 * the points scored this season, and the steps toward the next tier.
 */
export function SeasonStatus({ streak, className = "" }: { streak: SeasonStreak; className?: string }) {
  const total = gameConfig.STEPS_PER_TIER;
  const filled = stepsInTier(streak);
  const atTop = streak.stepsToNextTier == null;
  const next = streak.tier + 1;
  const stepsLabel = atTop ? `Top tier, ${streak.tier}x` : `${filled} of ${total} steps to ${next}x`;
  return (
    <section aria-label="Your season" className={`border-y border-line pt-3.5 pb-4 ${className}`}>
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="eyebrow">Streak tier</h2>
          <p className="mt-1 font-display text-[3.25rem] leading-[0.9] font-semibold tracking-[-0.04em] tabular" data-testid="tier">
            {streak.tier}
            <span className="text-accent">x</span>
          </p>
        </div>
        <div className="min-w-0 text-right">
          <h2 className="eyebrow">Points · {seasonMonth(streak.season)}</h2>
          <p className="mt-1 truncate font-display text-[3.25rem] leading-[0.9] font-semibold tracking-[-0.04em] tabular" data-testid="season-points">
            {streak.totalPoints.toLocaleString("en-US")}
          </p>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <StepBalls filled={filled} total={total} label={stepsLabel} />
          <p className="text-sm" data-testid="steps">
            {atTop ? (
              <span className="font-medium">Top tier</span>
            ) : (
              <>
                <span className="font-medium tabular">
                  {filled} of {total}
                </span>{" "}
                <span className="text-muted">steps to {next}x</span>
              </>
            )}
          </p>
        </div>
        {!atTop && (
          <p className="text-right text-sm text-muted">
            {streak.stepsToNextTier} more hit{streak.stepsToNextTier === 1 ? "" : "s"}
          </p>
        )}
      </div>
    </section>
  );
}
