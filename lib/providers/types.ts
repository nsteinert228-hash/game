/**
 * Provider interfaces (spec 6.1). All external sports data sits behind these
 * so vendors can be swapped. Times are ISO-8601 UTC strings.
 */
import type { StatType } from "@/config/game";
import type { PropLine } from "@/lib/lines";

export type { StatType, PropLine };

export type Sport = "nba" | "nfl" | "nhl" | "mlb" | "soccer";
export const SPORTS: readonly Sport[] = ["nba", "nfl", "nhl", "mlb", "soccer"];
export const US_SPORTS: readonly Sport[] = ["nfl", "nba", "nhl", "mlb"];

export interface Team {
  id: string;
  name: string;
  abbreviation: string;
}

export type GameStatusKind = "scheduled" | "in_progress" | "final" | "postponed" | "suspended" | "cancelled";

export interface Game {
  id: string;
  sport: Sport;
  /** League label, e.g. "NBA" or "EPL". */
  league: string;
  homeTeam: Team;
  awayTeam: Team;
  startsAt: string;
  status: GameStatusKind;
  /** National broadcast flag, when the feed provides it. */
  nationalBroadcast?: boolean | null;
  isPlayoff?: boolean;
}

export interface GameStatus {
  gameId: string;
  status: GameStatusKind;
  period?: number;
  clock?: string;
  startsAt: string;
}

export interface Player {
  id: string;
  name: string;
  teamId: string;
  position?: string | null;
}

export interface PropPlayer {
  playerId: string;
  name: string;
  teamId: string;
  position?: string | null;
  /** Main (consensus) line per stat that has a posted prop. */
  props: { stat: StatType; mainLine: number }[];
}

export interface GameOdds {
  gameId: string;
  /** Home team spread (negative = home favoured), or null. */
  spread: number | null;
  homeMoneyline: number | null;
  awayMoneyline: number | null;
}

export interface PlayerStatResult {
  value: number | null;
  /** False when the player did not record any participation. */
  participated: boolean;
}

export type InjuryStatus = "out" | "doubtful" | "questionable" | "probable" | "day_to_day" | "unknown";

export interface InjuryEntry {
  playerId: string;
  status: InjuryStatus;
  note?: string | null;
}

export interface TeamRecord {
  teamId: string;
  wins: number;
  losses: number;
  ties?: number;
  winPct: number;
}

export interface OddsProvider {
  readonly name: string;
  getPlayerPropLines(gameId: string, playerId: string, stat: StatType): Promise<PropLine[]>;
  getGameOdds(gameId: string): Promise<GameOdds>;
  listPlayersWithProps(gameId: string): Promise<PropPlayer[]>;
}

export interface PastGame {
  date: string;
  value: number;
  minutes: number;
  attempts: number | null;
  home: boolean | null;
}

export interface StatsProvider {
  getGameLog?(playerId: string, stat: StatType, before: string): Promise<PastGame[]>;
  readonly name: string;
  getSchedule(sport: Sport, gameDay: string): Promise<Game[]>;
  getRoster(gameId: string): Promise<Player[]>;
  getGameStatus(gameId: string): Promise<GameStatus>;
  getPlayerStat(gameId: string, playerId: string, stat: StatType): Promise<PlayerStatResult>;
  getInjuryReport(gameId: string): Promise<InjuryEntry[]>;
  getPlayerRecentAverages(playerId: string, stat: StatType, games: number): Promise<number | null>;
  getTeamRecord(teamId: string): Promise<TeamRecord>;
}

export interface Providers {
  odds: OddsProvider;
  stats: StatsProvider;
}

export class ProviderError extends Error {
  constructor(
    public provider: string,
    message: string,
    public status?: number,
  ) {
    super(`[${provider}] ${message}`);
    this.name = "ProviderError";
  }
}
