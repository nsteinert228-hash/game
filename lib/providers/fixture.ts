/**
 * FixtureProvider: replays recorded provider responses (spec 6.1). Used for
 * tests, local development and the backtest.
 *
 * A recording is a list of calls: { method, args, result, at? }. A lookup
 * returns the latest recording of that call whose `at` is not after the
 * provider clock, so a recording can describe how a feed changed over time
 * (an injury posted, a game going final, a stat correction).
 * Recordings are made with RecordingProvider (lib/providers/recording.ts).
 */
import fs from "node:fs";
import path from "node:path";
import type {
  Game,
  GameOdds,
  PastGame,
  GameStatus,
  InjuryEntry,
  OddsProvider,
  Player,
  PlayerStatResult,
  PropLine,
  PropPlayer,
  Sport,
  StatType,
  StatsProvider,
  TeamRecord,
} from "./types";
import { ProviderError } from "./types";

export type ProviderMethod =
  | "getPlayerPropLines"
  | "getGameLog"
  | "getGameOdds"
  | "listPlayersWithProps"
  | "getSchedule"
  | "getRoster"
  | "getGameStatus"
  | "getPlayerStat"
  | "getInjuryReport"
  | "getPlayerRecentAverages"
  | "getTeamRecord";

export interface RecordedCall {
  method: ProviderMethod;
  args: unknown[];
  result: unknown;
  /** ISO time the response was recorded. Omitted = valid at all times. */
  at?: string;
  /** Recorded error instead of a result. */
  error?: string;
}

export interface FixtureFile {
  gameDay: string;
  recordedWith?: string;
  calls: RecordedCall[];
}

export const callKey = (method: string, args: unknown[]) => `${method}:${JSON.stringify(args)}`;

export class FixtureStore {
  private byKey = new Map<string, RecordedCall[]>();

  constructor(calls: RecordedCall[] = []) {
    this.add(calls);
  }

  add(calls: RecordedCall[]): void {
    for (const c of calls) {
      const k = callKey(c.method, c.args);
      const list = this.byKey.get(k) ?? [];
      list.push(c);
      list.sort((a, b) => (a.at ? Date.parse(a.at) : 0) - (b.at ? Date.parse(b.at) : 0));
      this.byKey.set(k, list);
    }
  }

  /** Replace every recording of a call (handy in tests). */
  set(method: ProviderMethod, args: unknown[], result: unknown, at?: string): void {
    const k = callKey(method, args);
    if (!at) this.byKey.delete(k);
    this.add([{ method, args, result, at }]);
  }

  lookup(method: ProviderMethod, args: unknown[], now: Date): RecordedCall | undefined {
    const list = this.byKey.get(callKey(method, args));
    if (!list) return undefined;
    let found: RecordedCall | undefined;
    for (const c of list) {
      if (!c.at || Date.parse(c.at) <= now.getTime()) found = c;
    }
    return found;
  }

  /** Every recorded call (used to merge stores). */
  byKeyCalls(): RecordedCall[] {
    return [...this.byKey.values()].flat();
  }

  static fromDirectory(dir: string): FixtureStore {
    const store = new FixtureStore();
    if (!fs.existsSync(dir)) return store;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
      const data = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as FixtureFile;
      store.add(data.calls);
    }
    return store;
  }
}

export interface FixtureProviderOptions {
  store: FixtureStore;
  now?: () => Date;
  /** When set, every call throws (simulates a feed outage). */
  failing?: () => boolean;
}

export class FixtureProvider implements OddsProvider, StatsProvider {
  readonly name = "fixture";
  private store: FixtureStore;
  private now: () => Date;
  private failing: () => boolean;

  constructor(opts: FixtureProviderOptions) {
    this.store = opts.store;
    this.now = opts.now ?? (() => new Date());
    this.failing = opts.failing ?? (() => false);
  }

  private replay<T>(method: ProviderMethod, args: unknown[], fallback?: () => T): T {
    if (this.failing()) throw new ProviderError(this.name, `${method} unavailable (simulated outage)`, 503);
    const rec = this.store.lookup(method, args, this.now());
    if (!rec) {
      if (fallback) return fallback();
      throw new ProviderError(this.name, `no recording for ${callKey(method, args)}`, 404);
    }
    if (rec.error) throw new ProviderError(this.name, rec.error, 500);
    return structuredClone(rec.result) as T;
  }

  getPlayerPropLines(gameId: string, playerId: string, stat: StatType): Promise<PropLine[]> {
    return Promise.resolve(this.replay<PropLine[]>("getPlayerPropLines", [gameId, playerId, stat], () => []));
  }
  getGameOdds(gameId: string): Promise<GameOdds> {
    return Promise.resolve(
      this.replay<GameOdds>("getGameOdds", [gameId], () => ({ gameId, spread: null, homeMoneyline: null, awayMoneyline: null })),
    );
  }
  listPlayersWithProps(gameId: string): Promise<PropPlayer[]> {
    return Promise.resolve(this.replay<PropPlayer[]>("listPlayersWithProps", [gameId], () => []));
  }
  getSchedule(sport: Sport, gameDay: string): Promise<Game[]> {
    return Promise.resolve(this.replay<Game[]>("getSchedule", [sport, gameDay], () => []));
  }
  getRoster(gameId: string): Promise<Player[]> {
    return Promise.resolve(this.replay<Player[]>("getRoster", [gameId], () => []));
  }
  getGameStatus(gameId: string): Promise<GameStatus> {
    return Promise.resolve(this.replay<GameStatus>("getGameStatus", [gameId]));
  }
  getPlayerStat(gameId: string, playerId: string, stat: StatType): Promise<PlayerStatResult> {
    return Promise.resolve(this.replay<PlayerStatResult>("getPlayerStat", [gameId, playerId, stat]));
  }
  getInjuryReport(gameId: string): Promise<InjuryEntry[]> {
    return Promise.resolve(this.replay<InjuryEntry[]>("getInjuryReport", [gameId], () => []));
  }
  async getGameLog(playerId: string, stat: StatType, before: string) {
    return this.replay<PastGame[]>("getGameLog", [playerId, stat, before], () => []);
  }
  getPlayerRecentAverages(playerId: string, stat: StatType, games: number): Promise<number | null> {
    return Promise.resolve(this.replay<number | null>("getPlayerRecentAverages", [playerId, stat, games], () => null));
  }
  getTeamRecord(teamId: string): Promise<TeamRecord> {
    return Promise.resolve(
      this.replay<TeamRecord>("getTeamRecord", [teamId], () => ({ teamId, wins: 0, losses: 0, winPct: 0.5 })),
    );
  }
}
