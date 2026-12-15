/**
 * Game rules config. Every tunable rule value lives here (spec section 2.6).
 * Changing a value here changes scoring, the rules page and the simulation
 * output with no other code edits.
 */

export type StatType =
  | "points"
  | "rebounds"
  | "assists"
  | "threes_made"
  | "pra"
  | "passing_yards"
  | "rushing_yards"
  | "receiving_yards"
  | "receptions"
  | "shots_on_goal"
  | "goalie_saves"
  | "pitcher_strikeouts"
  | "total_bases"
  | "shots"
  | "shots_on_target";

export const STAT_TYPES: readonly StatType[] = [
  "points",
  "rebounds",
  "assists",
  "threes_made",
  "pra",
  "passing_yards",
  "rushing_yards",
  "receiving_yards",
  "receptions",
  "shots_on_goal",
  "goalie_saves",
  "pitcher_strikeouts",
  "total_bases",
  "shots",
  "shots_on_target",
] as const;

export interface StopConfig {
  /** Multiplier applied to BASE_POINTS on a hit. */
  multiplier: number;
  /** Target probability of a hit, used to choose the line. */
  targetProbability: number;
  /** Streak steps awarded on a hit at this stop. */
  streakSteps: number;
  /** True for the "safe" stop that is subject to the parking rule. */
  isSafe: boolean;
}

export interface GameConfig {
  CONFIG_VERSION: string;
  BASE_POINTS: number;
  STOPS: readonly StopConfig[];
  /** Multiplier of the sportsbook main line stop. */
  MAIN_MULTIPLIER: number;
  MIN_STOPS: number;
  STEPS_PER_TIER: number;
  MAX_TIER: number;
  MAX_CONSECUTIVE_SAFE: number;
  /** Decided: skipping a day (no pick) never costs a streak. */
  MISSED_DAY_RESETS_STREAK: boolean;
  /**
   * Decided: each season (calendar month) is a new competition. Streak,
   * points and the parking-rule count start from zero on the 1st.
   */
  STREAK_RESETS_EACH_SEASON: boolean;
  GAME_DAY_TIMEZONE: string;
  GAME_DAY_ROLLOVER_HOUR: number;
  SETTLE_DELAY_MINUTES: number;
  /**
   * A posted line is used as-is when its fair probability is within this
   * distance of a stop's target; otherwise neighbouring lines are interpolated.
   */
  LINE_MATCH_TOLERANCE: number;
  /** Count stats whose main line is under this use a Poisson model. */
  POISSON_MAX_MEAN: number;
  /** Per-stat standard deviation used by the normal fallback model. */
  STAT_STDDEV: Record<StatType, number>;
  STAT_LABELS: Record<StatType, { singular: string; plural: string; short: string }>;
}

export const gameConfig: GameConfig = {
  CONFIG_VERSION: "2026.3",
  BASE_POINTS: 100,
  // Decided: harder picks earn up to three steps toward the next streak
  // tier. A 0.5x hit scores points but no step, and sitting out changes nothing.
  STOPS: [
    { multiplier: 0.5, targetProbability: 0.85, streakSteps: 0, isSafe: true },
    { multiplier: 1, targetProbability: 0.5, streakSteps: 1, isSafe: false },
    { multiplier: 2, targetProbability: 0.25, streakSteps: 2, isSafe: false },
    { multiplier: 3, targetProbability: 0.165, streakSteps: 2, isSafe: false },
    { multiplier: 4, targetProbability: 0.125, streakSteps: 2, isSafe: false },
    { multiplier: 5, targetProbability: 0.1, streakSteps: 3, isSafe: false },
  ],
  MAIN_MULTIPLIER: 1,
  MIN_STOPS: 3,
  STEPS_PER_TIER: 3,
  MAX_TIER: 5,
  MAX_CONSECUTIVE_SAFE: 2,
  MISSED_DAY_RESETS_STREAK: false,
  STREAK_RESETS_EACH_SEASON: true,
  GAME_DAY_TIMEZONE: "America/New_York",
  GAME_DAY_ROLLOVER_HOUR: 5,
  SETTLE_DELAY_MINUTES: 60,
  LINE_MATCH_TOLERANCE: 0.03,
  POISSON_MAX_MEAN: 10,
  STAT_STDDEV: {
    points: 7.5,
    rebounds: 3.2,
    assists: 2.8,
    threes_made: 1.5,
    pra: 9.5,
    passing_yards: 62,
    rushing_yards: 28,
    receiving_yards: 30,
    receptions: 2.2,
    shots_on_goal: 1.6,
    goalie_saves: 6,
    pitcher_strikeouts: 2.1,
    total_bases: 1.4,
    shots: 1.5,
    shots_on_target: 1.0,
  },
  STAT_LABELS: {
    points: { singular: "point", plural: "points", short: "PTS" },
    rebounds: { singular: "rebound", plural: "rebounds", short: "REB" },
    assists: { singular: "assist", plural: "assists", short: "AST" },
    threes_made: { singular: "three-pointer made", plural: "three-pointers made", short: "3PM" },
    pra: { singular: "point + rebound + assist", plural: "points + rebounds + assists", short: "PRA" },
    passing_yards: { singular: "passing yard", plural: "passing yards", short: "PASS YDS" },
    rushing_yards: { singular: "rushing yard", plural: "rushing yards", short: "RUSH YDS" },
    receiving_yards: { singular: "receiving yard", plural: "receiving yards", short: "REC YDS" },
    receptions: { singular: "reception", plural: "receptions", short: "REC" },
    shots_on_goal: { singular: "shot on goal", plural: "shots on goal", short: "SOG" },
    goalie_saves: { singular: "save", plural: "saves", short: "SV" },
    pitcher_strikeouts: { singular: "strikeout", plural: "strikeouts", short: "K" },
    total_bases: { singular: "total base", plural: "total bases", short: "TB" },
    shots: { singular: "shot", plural: "shots", short: "SH" },
    shots_on_target: { singular: "shot on target", plural: "shots on target", short: "SOT" },
  },
};

export default gameConfig;

export function stopConfigFor(multiplier: number, config: GameConfig = gameConfig): StopConfig {
  const stop = config.STOPS.find((s) => s.multiplier === multiplier);
  if (!stop) throw new Error(`Unknown multiplier ${multiplier}`);
  return stop;
}

export function formatMultiplier(m: number): string {
  return `${m}x`;
}

/**
 * What a stop is worth before the streak tier is applied: 50, 100, 200… This is
 * how players see the stops; the streak tier is the only multiplier they see.
 */
export function stopPoints(multiplier: number, config: GameConfig = gameConfig): number {
  return Math.round(config.BASE_POINTS * multiplier);
}

// A correction must replay the rules that were in force when the card was created.
export function rulesForCard(version: string, current = gameConfig): GameConfig {
  if (version !== "2026.2" && version !== "2026.1") return current;
  return {
    ...current,
    CONFIG_VERSION: version,
    STOPS: current.STOPS.map(stop => ({ ...stop, streakSteps: stop.isSafe ? 0 : 1 })),
  };
}
