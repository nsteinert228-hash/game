/**
 * Automated card pipeline thresholds (spec 3A). Every pipeline threshold
 * lives here.
 */
import type { StatType } from "@/config/game";
import type { InjuryStatus, Sport } from "@/lib/providers/types";

export interface PipelineConfig {
  /** Global kill switch in addition to the database pause flags. */
  AUTOMATION_ENABLED: boolean;

  // 3A.1 Choosing the game
  GENERATE_START_HOUR_ET: number;
  PRIMETIME_START_HOUR_ET: number;
  PRIMETIME_END_HOUR_ET: number;
  /** Order in which leagues are considered as fallback. */
  US_SPORTS: Sport[];
  SOCCER_LEAGUES: string[];
  WEIGHTS: {
    nationalBroadcast: number;
    standalone: number;
    teamQuality: number;
    closeness: number;
    sportRotationPenalty: number;
    teamRotationPenalty: number;
    playoffBonus: number;
  };
  /** Spread (points/goals/runs) at which closeness scores 0, per sport. */
  CLOSENESS_MAX_SPREAD: Record<Sport, number>;
  SPORT_ROTATION_LOOKBACK: number;
  TEAM_ROTATION_LOOKBACK: number;

  // 3A.2 Choosing the player and stat
  ALLOWED_STATS: Record<Sport, StatType[]>;
  /** Headline stat used to rank players. NFL falls back to the top non-QB yardage line. */
  HEADLINE_STAT: Record<Sport, StatType>;
  NFL_FALLBACK_HEADLINE_STATS: StatType[];
  EXCLUDED_INJURY_STATUSES: InjuryStatus[];
  PLAYER_REPEAT_LOOKBACK: number;
  /** How many players per game to try before moving to the next game. */
  MAX_PLAYERS_PER_GAME: number;

  // 3A.3 Validation and publishing
  MIN_STOPS: number;
  TARGET_STOPS: number;
  MAIN_PROBABILITY_MIN: number;
  MAIN_PROBABILITY_MAX: number;
  MAX_ODDS_AGE_MINUTES: number;
  MIN_HOURS_BEFORE_START: number;
  /** No card if nothing is published this long before the last candidate game starts. */
  CUTOFF_HOURS_BEFORE_LAST_GAME: number;
  NO_CARD_ALERT_HOUR_ET: number;
  RECENT_GAMES_FOR_CONTEXT: number;
  CONTEXT_TEMPLATES: string[];

  // 3A.4 Monitoring
  REPLACE_MIN_MINUTES_BEFORE_LOCK: number;
  MAX_REPLACEMENTS_PER_DAY: number;

  // 3A.5 Settlement
  SETTLE_CONFIRM_GAP_MINUTES: number;
  HOLD_AFTER_HOURS: number;
  TYPICAL_GAME_MINUTES: Record<Sport, number>;
  STAT_CEILING: Record<StatType, number>;

  // 3A.7 Alerts
  PROVIDER_ERROR_ALERT_MINUTES: number;
  JOB_FAILURES_BEFORE_ALERT: number;

  // Notifications
  REMINDER_HOURS_BEFORE_LOCK: number;
  RESULT_EMAIL_HOUR_ET: number;

  // Jobs
  JOB_LOCK_SECONDS: number;
}

export const pipelineConfig: PipelineConfig = {
  AUTOMATION_ENABLED: true,

  GENERATE_START_HOUR_ET: 6,
  PRIMETIME_START_HOUR_ET: 18,
  PRIMETIME_END_HOUR_ET: 22.5,
  // Each balldontlie league is a separate paid subscription (props/odds need
  // the GOAT tier, about $40/league/month). Start with NFL and NBA only; add
  // "nhl"/"mlb" here, or soccer leagues below, once subscribed.
  US_SPORTS: ["nfl", "nba"],
  SOCCER_LEAGUES: [],
  WEIGHTS: {
    nationalBroadcast: 1,
    standalone: 1,
    teamQuality: 1,
    closeness: 1,
    sportRotationPenalty: 0.5,
    teamRotationPenalty: 0.5,
    playoffBonus: 1,
  },
  CLOSENESS_MAX_SPREAD: { nfl: 14, nba: 15, nhl: 2.5, mlb: 2.5, soccer: 2 },
  SPORT_ROTATION_LOOKBACK: 3,
  TEAM_ROTATION_LOOKBACK: 7,

  ALLOWED_STATS: {
    nba: ["points", "rebounds", "assists", "threes_made", "pra"],
    nfl: ["passing_yards", "rushing_yards", "receiving_yards", "receptions"],
    nhl: ["shots_on_goal", "goalie_saves"],
    mlb: ["pitcher_strikeouts", "total_bases"],
    soccer: ["shots", "shots_on_target"],
  },
  HEADLINE_STAT: {
    nba: "points",
    nfl: "passing_yards",
    nhl: "shots_on_goal",
    mlb: "pitcher_strikeouts",
    soccer: "shots",
  },
  NFL_FALLBACK_HEADLINE_STATS: ["receiving_yards", "rushing_yards"],
  EXCLUDED_INJURY_STATUSES: ["out", "doubtful", "questionable"],
  PLAYER_REPEAT_LOOKBACK: 14,
  MAX_PLAYERS_PER_GAME: 5,

  MIN_STOPS: 3,
  TARGET_STOPS: 5,
  MAIN_PROBABILITY_MIN: 0.42,
  MAIN_PROBABILITY_MAX: 0.58,
  MAX_ODDS_AGE_MINUTES: 30,
  MIN_HOURS_BEFORE_START: 3,
  CUTOFF_HOURS_BEFORE_LAST_GAME: 3,
  NO_CARD_ALERT_HOUR_ET: 11,
  RECENT_GAMES_FOR_CONTEXT: 10,
  CONTEXT_TEMPLATES: ["Averaging {avg} {stat} over his last {n} games"],

  REPLACE_MIN_MINUTES_BEFORE_LOCK: 90,
  MAX_REPLACEMENTS_PER_DAY: 1,

  SETTLE_CONFIRM_GAP_MINUTES: 10,
  HOLD_AFTER_HOURS: 6,
  TYPICAL_GAME_MINUTES: { nfl: 195, nba: 150, nhl: 160, mlb: 190, soccer: 115 },
  STAT_CEILING: {
    points: 100,
    rebounds: 40,
    assists: 35,
    threes_made: 20,
    pra: 130,
    passing_yards: 700,
    rushing_yards: 400,
    receiving_yards: 400,
    receptions: 25,
    shots_on_goal: 20,
    goalie_saves: 80,
    pitcher_strikeouts: 25,
    total_bases: 20,
    shots: 20,
    shots_on_target: 15,
  },

  PROVIDER_ERROR_ALERT_MINUTES: 30,
  JOB_FAILURES_BEFORE_ALERT: 2,

  REMINDER_HOURS_BEFORE_LOCK: 2,
  RESULT_EMAIL_HOUR_ET: 8,

  JOB_LOCK_SECONDS: 300,
};

export default pipelineConfig;
