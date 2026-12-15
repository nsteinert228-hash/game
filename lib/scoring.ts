/**
 * Scoring and streak rules (spec 2.4 and 2.5). Pure and deterministic:
 * every rule value comes from config/game.ts.
 */
import { gameConfig, stopConfigFor, type GameConfig } from "@/config/game";

export interface StreakState {
  streakSteps: number;
  currentHitStreak: number;
  bestStreakSteps: number;
  consecutiveSafePicks: number;
  totalPoints: number;
}

export const INITIAL_STREAK_STATE: StreakState = Object.freeze({
  streakSteps: 0,
  currentHitStreak: 0,
  bestStreakSteps: 0,
  consecutiveSafePicks: 0,
  totalPoints: 0,
});

/** What happened to the user on one card. */
export type CardOutcome =
  | { kind: "hit"; multiplier: number }
  | { kind: "miss"; multiplier: number }
  | { kind: "void"; multiplier?: number }
  | { kind: "none" };

export interface ScoredOutcome {
  points: number;
  /** Tier held before this pick was settled. */
  tierAtPick: number;
  streakStepsBefore: number;
  streakStepsAfter: number;
  before: StreakState;
  after: StreakState;
}

export function tierFor(streakSteps: number, config: GameConfig = gameConfig): number {
  return Math.min(1 + Math.floor(Math.max(0, streakSteps) / config.STEPS_PER_TIER), config.MAX_TIER);
}

/** Steps needed to reach the next tier, or null at the max tier. */
export function stepsToNextTier(streakSteps: number, config: GameConfig = gameConfig): number | null {
  const tier = tierFor(streakSteps, config);
  if (tier >= config.MAX_TIER) return null;
  return tier * config.STEPS_PER_TIER - streakSteps;
}

export function pointsForHit(multiplier: number, tier: number, config: GameConfig = gameConfig): number {
  // Round to avoid floating point noise (0.5 x 100 x 3 etc. are all integers in practice).
  return Math.round(config.BASE_POINTS * multiplier * tier);
}

export function isSafeMultiplier(multiplier: number, config: GameConfig = gameConfig): boolean {
  return stopConfigFor(multiplier, config).isSafe;
}

/** Parking rule: may this user take the safe (0.5x) stop on the next card? */
export function isSafeStopAllowed(consecutiveSafePicks: number, config: GameConfig = gameConfig): boolean {
  return consecutiveSafePicks < config.MAX_CONSECUTIVE_SAFE;
}

/** A pick is a hit when the final stat is strictly greater than the line. */
export function isHit(line: number, finalValue: number): boolean {
  return finalValue > line;
}

/** Apply one card's outcome to a user's streak state. */
export function applyOutcome(
  state: StreakState,
  outcome: CardOutcome,
  config: GameConfig = gameConfig,
): ScoredOutcome {
  const before = { ...state };
  const tierAtPick = tierFor(state.streakSteps, config);
  const after: StreakState = { ...state };
  let points = 0;

  switch (outcome.kind) {
    case "hit": {
      const stop = stopConfigFor(outcome.multiplier, config);
      points = pointsForHit(outcome.multiplier, tierAtPick, config);
      after.streakSteps = state.streakSteps + stop.streakSteps;
      after.currentHitStreak = state.currentHitStreak + 1;
      after.consecutiveSafePicks = stop.isSafe ? state.consecutiveSafePicks + 1 : 0;
      break;
    }
    case "miss": {
      const stop = stopConfigFor(outcome.multiplier, config);
      after.streakSteps = 0;
      after.currentHitStreak = 0;
      after.consecutiveSafePicks = stop.isSafe ? state.consecutiveSafePicks + 1 : 0;
      break;
    }
    case "void":
      // Unchanged, 0 points, and the day does not count for the parking rule.
      break;
    case "none":
      if (config.MISSED_DAY_RESETS_STREAK) {
        after.streakSteps = 0;
        after.currentHitStreak = 0;
      }
      break;
  }

  after.totalPoints = state.totalPoints + points;
  after.bestStreakSteps = Math.max(state.bestStreakSteps, after.streakSteps);

  return {
    points,
    tierAtPick,
    streakStepsBefore: state.streakSteps,
    streakStepsAfter: after.streakSteps,
    before,
    after,
  };
}

/** State at the start of a new season (calendar month): everything starts over. */
export function startSeason(state: StreakState, config: GameConfig = gameConfig): StreakState {
  return config.STREAK_RESETS_EACH_SEASON ? { ...INITIAL_STREAK_STATE } : { ...state };
}

/** Replay a whole ordered history of outcomes from scratch. */
export function replay(
  outcomes: readonly CardOutcome[],
  config: GameConfig = gameConfig,
  initial: StreakState = INITIAL_STREAK_STATE,
): { state: StreakState; scored: ScoredOutcome[] } {
  let state = { ...initial };
  const scored: ScoredOutcome[] = [];
  for (const o of outcomes) {
    const s = applyOutcome(state, o, config);
    scored.push(s);
    state = s.after;
  }
  return { state, scored };
}

/**
 * Parking-rule counter derived from a list of played picks (oldest first),
 * ignoring voided picks. Used at pick time so an unsettled previous card
 * still counts.
 */
export function consecutiveSafeFromHistory(
  multipliersOldestFirst: readonly number[],
  config: GameConfig = gameConfig,
): number {
  let n = 0;
  for (const m of multipliersOldestFirst) n = isSafeMultiplier(m, config) ? n + 1 : 0;
  return n;
}

export interface HitPreview {
  multiplier: number;
  tier: number;
  points: number;
  streakStepsOnHit: number;
  tierOnHit: number;
  streakStepsOnMiss: number;
  tierOnMiss: number;
}

/** "If you hit" preview shown under the slider. */
export function previewPick(
  state: Pick<StreakState, "streakSteps">,
  multiplier: number,
  config: GameConfig = gameConfig,
): HitPreview {
  const tier = tierFor(state.streakSteps, config);
  const stop = stopConfigFor(multiplier, config);
  const onHit = state.streakSteps + stop.streakSteps;
  return {
    multiplier,
    tier,
    points: pointsForHit(multiplier, tier, config),
    streakStepsOnHit: onHit,
    tierOnHit: tierFor(onHit, config),
    streakStepsOnMiss: 0,
    tierOnMiss: tierFor(0, config),
  };
}
