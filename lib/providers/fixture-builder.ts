/**
 * Builds FixtureProvider recordings from a compact description of games.
 * Used by tests and by scripts/make-fixtures.ts to produce synthetic days
 * for local development and the backtest.
 */
import { gameConfig, type StatType } from "@/config/game";
import { pipelineConfig } from "@/config/pipeline";
import { normalCdf, poissonOver, roundToHalfPoint, type PropLine } from "@/lib/lines";
import type { RecordedCall } from "./fixture";
import type { Game, GameStatusKind, InjuryStatus, Player, PropPlayer, Sport, Team } from "./types";

export interface SyntheticProp {
  stat: StatType;
  /** Expected value of the stat; lines are priced off this. */
  mean: number;
  /** Post alternate lines (true) or only the main line (false). */
  alternates?: boolean;
  /** Override the main-line over probability (default ~0.5). */
  mainOverProbability?: number;
  /** Final stat value (as of the final status). */
  final?: number;
  /** Later corrections: value changes at a time. */
  corrections?: { at: string; value: number }[];
  /** ISO time the prices were last updated (default: omitted = fresh). */
  updatedAt?: string;
}

export interface SyntheticPlayer {
  id: string;
  name: string;
  teamId: string;
  position?: string;
  props: SyntheticProp[];
  injury?: InjuryStatus;
  /** Injury status that appears later (e.g. ruled out on game day). */
  injuryTimeline?: { at: string; status: InjuryStatus }[];
  participated?: boolean;
  recentAverage?: Partial<Record<StatType, number>>;
}

export interface SyntheticGame {
  id: string;
  sport: Sport;
  league?: string;
  gameDay: string;
  home: Team;
  away: Team;
  startsAt: string;
  nationalBroadcast?: boolean | null;
  isPlayoff?: boolean;
  spread?: number | null;
  homeWinPct?: number;
  awayWinPct?: number;
  players: SyntheticPlayer[];
  /** Status changes over time; default scheduled -> in_progress -> final. */
  statusTimeline?: { at: string; status: GameStatusKind; startsAt?: string }[];
  finalAt?: string;
}

export function probToAmerican(p: number): number {
  const q = Math.min(0.995, Math.max(0.005, p));
  const raw = q >= 0.5 ? -(q / (1 - q)) * 100 : ((1 - q) / q) * 100;
  return Math.round(raw);
}

const isCountStat = (mean: number) => mean < gameConfig.POISSON_MAX_MEAN;

function overProb(stat: StatType, mean: number, line: number): number {
  if (isCountStat(mean)) return poissonOver(line, mean);
  return 1 - normalCdf((line - mean) / gameConfig.STAT_STDDEV[stat]);
}

/** Price a player prop like a sportsbook: a -110/-110-ish main line plus one-sided alternates. */
export function priceProp(prop: SyntheticProp, vig = 1.0476): PropLine[] {
  const { stat, mean } = prop;
  // Main line: the half point whose over probability is closest to 50%.
  let main = roundToHalfPoint(mean);
  let best = Infinity;
  for (let l = Math.max(0.5, roundToHalfPoint(mean) - 3); l <= roundToHalfPoint(mean) + 3; l += 1) {
    const d = Math.abs(overProb(stat, mean, l) - 0.5);
    if (d < best) {
      best = d;
      main = l;
    }
  }
  const pMain = prop.mainOverProbability ?? overProb(stat, mean, main);
  const lines: PropLine[] = [
    {
      line: main,
      overPrice: probToAmerican((pMain * vig)),
      underPrice: probToAmerican(((1 - pMain) * vig)),
      isMain: true,
      updatedAt: prop.updatedAt,
    },
  ];
  if (prop.alternates) {
    const step = isCountStat(mean) ? 1 : Math.max(1, Math.round(gameConfig.STAT_STDDEV[stat] / 4));
    for (let k = 1; k <= 14; k++) {
      for (const l of [main - k * step, main + k * step]) {
        if (l < 0.5) continue;
        const p = overProb(stat, mean, l);
        if (p > 0.97 || p < 0.04) continue;
        lines.push({ line: l, overPrice: probToAmerican(p * vig), underPrice: null, updatedAt: prop.updatedAt });
      }
    }
  }
  return lines;
}

export function buildGameCalls(g: SyntheticGame): RecordedCall[] {
  const calls: RecordedCall[] = [];
  const game: Game = {
    id: g.id,
    sport: g.sport,
    league: g.league ?? g.sport.toUpperCase(),
    homeTeam: g.home,
    awayTeam: g.away,
    startsAt: g.startsAt,
    status: "scheduled",
    nationalBroadcast: g.nationalBroadcast ?? null,
    isPlayoff: g.isPlayoff ?? false,
  };
  const finalAt =
    g.finalAt ?? new Date(Date.parse(g.startsAt) + pipelineConfig.TYPICAL_GAME_MINUTES[g.sport] * 60000).toISOString();

  // Status timeline.
  const timeline = g.statusTimeline ?? [
    { at: g.startsAt, status: "in_progress" as GameStatusKind },
    { at: finalAt, status: "final" as GameStatusKind },
  ];
  calls.push({ method: "getGameStatus", args: [g.id], result: { gameId: g.id, status: "scheduled", startsAt: g.startsAt } });
  let currentStart = g.startsAt;
  for (const t of timeline) {
    currentStart = t.startsAt ?? currentStart;
    calls.push({ method: "getGameStatus", args: [g.id], at: t.at, result: { gameId: g.id, status: t.status, startsAt: currentStart } });
  }

  const roster: Player[] = g.players.map((p) => ({ id: p.id, name: p.name, teamId: p.teamId, position: p.position ?? null }));
  calls.push({ method: "getRoster", args: [g.id], result: roster });

  const withProps: PropPlayer[] = [];
  for (const p of g.players) {
    const props: PropPlayer["props"] = [];
    for (const prop of p.props) {
      const lines = priceProp(prop);
      props.push({ stat: prop.stat, mainLine: lines.find((l) => l.isMain)!.line });
      calls.push({ method: "getPlayerPropLines", args: [g.id, p.id, prop.stat], result: lines });
      const avg = p.recentAverage?.[prop.stat] ?? Math.round(prop.mean * 10) / 10;
      calls.push({
        method: "getPlayerRecentAverages",
        args: [p.id, prop.stat, pipelineConfig.RECENT_GAMES_FOR_CONTEXT],
        result: avg,
      });
      const participated = p.participated ?? true;
      calls.push({
        method: "getPlayerStat",
        args: [g.id, p.id, prop.stat],
        at: finalAt,
        result: { value: participated ? prop.final ?? Math.round(prop.mean) : null, participated },
      });
      for (const c of prop.corrections ?? []) {
        calls.push({ method: "getPlayerStat", args: [g.id, p.id, prop.stat], at: c.at, result: { value: c.value, participated: true } });
      }
    }
    if (props.length) withProps.push({ playerId: p.id, name: p.name, teamId: p.teamId, position: p.position ?? null, props });
  }
  calls.push({ method: "listPlayersWithProps", args: [g.id], result: withProps });

  const injuries = g.players.filter((p) => p.injury).map((p) => ({ playerId: p.id, status: p.injury!, note: null }));
  calls.push({ method: "getInjuryReport", args: [g.id], result: injuries });
  const changes = g.players.flatMap((p) => (p.injuryTimeline ?? []).map((t) => ({ ...t, playerId: p.id })));
  changes.sort((a, b) => a.at.localeCompare(b.at));
  const state = new Map(injuries.map((i) => [i.playerId, i.status]));
  for (const c of changes) {
    state.set(c.playerId, c.status);
    calls.push({
      method: "getInjuryReport",
      args: [g.id],
      at: c.at,
      result: [...state.entries()].map(([playerId, status]) => ({ playerId, status, note: null })),
    });
  }

  calls.push({
    method: "getGameOdds",
    args: [g.id],
    result: { gameId: g.id, spread: g.spread ?? null, homeMoneyline: null, awayMoneyline: null },
  });
  calls.push({
    method: "getTeamRecord",
    args: [g.home.id],
    result: { teamId: g.home.id, wins: 0, losses: 0, winPct: g.homeWinPct ?? 0.5 },
  });
  calls.push({
    method: "getTeamRecord",
    args: [g.away.id],
    result: { teamId: g.away.id, wins: 0, losses: 0, winPct: g.awayWinPct ?? 0.5 },
  });
  return calls;
}

/** Schedule calls: one per sport per game day, listing every game. */
export function buildScheduleCalls(games: SyntheticGame[]): RecordedCall[] {
  const byKey = new Map<string, Game[]>();
  for (const g of games) {
    const k = `${g.sport}|${g.gameDay}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push({
      id: g.id,
      sport: g.sport,
      league: g.league ?? g.sport.toUpperCase(),
      homeTeam: g.home,
      awayTeam: g.away,
      startsAt: g.startsAt,
      status: "scheduled",
      nationalBroadcast: g.nationalBroadcast ?? null,
      isPlayoff: g.isPlayoff ?? false,
    });
  }
  return [...byKey.entries()].map(([k, list]) => {
    const [sport, gameDay] = k.split("|");
    return { method: "getSchedule", args: [sport, gameDay], result: list };
  });
}

export function buildCalls(games: SyntheticGame[]): RecordedCall[] {
  return [...buildScheduleCalls(games), ...games.flatMap(buildGameCalls)];
}
