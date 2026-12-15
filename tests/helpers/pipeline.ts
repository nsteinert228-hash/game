import { FixtureProvider, FixtureStore } from "@/lib/providers/fixture";
import { buildCalls, type SyntheticGame, type SyntheticPlayer } from "@/lib/providers/fixture-builder";
import { etTimeOnGameDay } from "@/lib/gameday";
import type { Providers, Sport } from "@/lib/providers/types";

export class TestClock {
  constructor(public t: Date) {}
  now = () => this.t;
  set(iso: string | Date) {
    this.t = new Date(iso);
  }
  advance(minutes: number) {
    this.t = new Date(this.t.getTime() + minutes * 60000);
  }
}

export function makeProviders(games: SyntheticGame[], clock: TestClock, opts: { failing?: () => boolean } = {}) {
  const store = new FixtureStore(buildCalls(games));
  const p = new FixtureProvider({ store, now: clock.now, failing: opts.failing });
  const providers: Providers = { odds: p, stats: p };
  return { store, providers };
}

const team = (sport: Sport, name: string) => ({ id: `${sport}:${name.toLowerCase().replace(/\s+/g, "-")}`, name, abbreviation: name.slice(0, 3).toUpperCase() });

export function star(id: string, name: string, teamId: string, mean = 27, extra: Partial<SyntheticPlayer> = {}): SyntheticPlayer {
  return {
    id,
    name,
    teamId,
    props: [
      { stat: "points", mean, alternates: true, final: Math.round(mean) + 2 },
      { stat: "rebounds", mean: 6.2, alternates: false, final: 7 },
    ],
    ...extra,
  };
}

let gameSeq = 0;
export function nbaGame(
  gameDay: string,
  hourEt: number,
  homeName: string,
  awayName: string,
  players?: (home: string, away: string) => SyntheticPlayer[],
  over: Partial<SyntheticGame> = {},
): SyntheticGame {
  gameSeq++;
  const home = team("nba", homeName);
  const away = team("nba", awayName);
  const id = `nba:g${gameSeq}`;
  return {
    id,
    sport: "nba",
    league: "NBA",
    gameDay,
    home,
    away,
    startsAt: etTimeOnGameDay(gameDay, hourEt).toISOString(),
    spread: 3,
    homeWinPct: 0.6,
    awayWinPct: 0.55,
    players: players
      ? players(home.id, away.id)
      : [star(`nba:p${gameSeq}a`, `${homeName} Star`, home.id, 28), star(`nba:p${gameSeq}b`, `${awayName} Guard`, away.id, 22)],
    ...over,
  };
}

export function nhlGame(gameDay: string, hourEt: number, homeName: string, awayName: string, over: Partial<SyntheticGame> = {}): SyntheticGame {
  gameSeq++;
  const home = team("nhl", homeName);
  const away = team("nhl", awayName);
  return {
    id: `nhl:g${gameSeq}`,
    sport: "nhl",
    league: "NHL",
    gameDay,
    home,
    away,
    startsAt: etTimeOnGameDay(gameDay, hourEt).toISOString(),
    spread: 1.5,
    players: [
      {
        id: `nhl:p${gameSeq}`,
        name: `${homeName} Winger`,
        teamId: home.id,
        props: [{ stat: "shots_on_goal", mean: 3.6, alternates: true, final: 5 }],
      },
    ],
    ...over,
  };
}
