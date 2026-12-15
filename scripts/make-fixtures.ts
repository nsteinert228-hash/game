/**
 * Generate synthetic FixtureProvider recordings: a realistic-looking slate of
 * NFL, NBA, NHL, MLB and EPL games per day with props, injuries, results.
 * Teams and players are fictional.
 *
 *   npm run fixtures:generate -- --start 2026-10-01 --days 40 --out fixtures/backtest
 *   npm run fixtures:generate -- --start today --days 7 --out fixtures/dev
 */
import fs from "node:fs";
import path from "node:path";
import type { StatType } from "@/config/game";
import { gameConfig } from "@/config/game";
import { addDays, etTimeOnGameDay, gameDayFor, parseGameDay } from "@/lib/gameday";
import { buildCalls, type SyntheticGame, type SyntheticPlayer, type SyntheticProp } from "@/lib/providers/fixture-builder";
import type { FixtureFile } from "@/lib/providers/fixture";
import type { Sport, Team } from "@/lib/providers/types";

const args = process.argv.slice(2);
const arg = (n: string, d: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : d;
};
const startArg = arg("start", "2026-10-01");
const START = startArg === "today" ? gameDayFor(new Date()) : startArg;
const DAYS = Number(arg("days", "40"));
const OUT = arg("out", "fixtures/backtest");
let seed = Number(arg("seed", "7")) >>> 0;

function rand(): number {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const between = (a: number, b: number) => a + rand() * (b - a);
function normal(mean: number, sd: number) {
  const u = Math.max(1e-9, rand());
  const v = rand();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function poisson(l: number) {
  const L = Math.exp(-l);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > L);
  return k - 1;
}

const CITIES = ["Harbor City", "Pine Valley", "Redstone", "Lakeshore", "Granite Falls", "Silver Bay", "Westport", "Northfield", "Ironwood", "Cedar Point", "Bridgeton", "Summit", "Riverside", "Oakmont", "Brightwater", "Stonegate"];
const MASCOTS: Record<Sport, string[]> = {
  nba: ["Comets", "Foxes", "Titans", "Herons", "Vipers", "Monarchs", "Rockets", "Wolves", "Hawks", "Stallions", "Owls", "Pilots", "Sentinels", "Rays"],
  nfl: ["Ironclads", "Rangers", "Marauders", "Bison", "Thunder", "Gulls", "Miners", "Knights", "Raptors", "Admirals", "Coyotes", "Bears", "Sharks", "Pioneers"],
  nhl: ["Blizzard", "Frost", "Glaciers", "Huskies", "Lumberjacks", "Avalanche", "Yetis", "Polars", "Storm", "Narwhals", "Lynx", "Moose", "Orcas", "Puffins"],
  mlb: ["Mariners", "Clippers", "Aces", "Barons", "Cardinals", "Drovers", "Sluggers", "Mavericks", "Saints", "Robins", "Canaries", "Hornets", "Lancers", "Rovers"],
  soccer: ["United", "Athletic", "Rovers", "Albion", "Wanderers", "City", "Town", "Villa", "Forest", "Palace", "Harriers", "County", "Argyle", "Orient"],
};
const FIRST = ["Jalen", "Marcus", "Theo", "Andre", "Luca", "Mateo", "Darius", "Elias", "Kofi", "Jonah", "Rafael", "Owen", "Isaiah", "Niko", "Callum", "Tariq", "Bastian", "Kai", "Emeka", "Silas"];
const LAST = ["Hartwell", "Okafor", "Lindqvist", "Moreau", "Castellanos", "Brennan", "Adebayo", "Kowalski", "Whitfield", "Novak", "Tanaka", "Delacroix", "Ashford", "Mbeki", "Sorensen", "Valdez", "Quinlan", "Petrov", "Yilmaz", "Abernathy"];

const teams: Record<Sport, Team[]> = Object.fromEntries(
  (Object.keys(MASCOTS) as Sport[]).map((s) => [
    s,
    MASCOTS[s].map((m, i) => {
      const name = `${CITIES[i % CITIES.length]} ${m}`;
      return { id: `${s}:t${i}`, name, abbreviation: name.split(" ").map((w) => w[0]).join("").slice(0, 3).toUpperCase() };
    }),
  ]),
) as Record<Sport, Team[]>;

// Stable fictional rosters: per team, a handful of players with stat profiles.
type Profile = { stat: StatType; mean: number }[];
const ROSTER_TEMPLATES: Record<Sport, { pos: string; profile: () => Profile }[]> = {
  nba: [
    { pos: "G", profile: () => [{ stat: "points", mean: between(22, 31) }, { stat: "assists", mean: between(5, 10) }, { stat: "threes_made", mean: between(2, 4) }, { stat: "pra", mean: between(34, 45) }] },
    { pos: "F", profile: () => [{ stat: "points", mean: between(16, 25) }, { stat: "rebounds", mean: between(6, 12) }, { stat: "pra", mean: between(26, 38) }] },
    { pos: "C", profile: () => [{ stat: "points", mean: between(12, 20) }, { stat: "rebounds", mean: between(9, 13) }] },
  ],
  nfl: [
    { pos: "QB", profile: () => [{ stat: "passing_yards", mean: between(205, 285) }] },
    { pos: "WR", profile: () => [{ stat: "receiving_yards", mean: between(55, 90) }, { stat: "receptions", mean: between(4.5, 7.5) }] },
    { pos: "RB", profile: () => [{ stat: "rushing_yards", mean: between(50, 85) }, { stat: "receptions", mean: between(2, 4) }] },
  ],
  nhl: [
    { pos: "C", profile: () => [{ stat: "shots_on_goal", mean: between(2.6, 4.2) }] },
    { pos: "W", profile: () => [{ stat: "shots_on_goal", mean: between(2.2, 3.8) }] },
    { pos: "G", profile: () => [{ stat: "goalie_saves", mean: between(24, 31) }] },
  ],
  mlb: [
    { pos: "SP", profile: () => [{ stat: "pitcher_strikeouts", mean: between(4.5, 7.8) }] },
    { pos: "1B", profile: () => [{ stat: "total_bases", mean: between(1.3, 2.0) }] },
    { pos: "OF", profile: () => [{ stat: "total_bases", mean: between(1.2, 1.9) }] },
  ],
  soccer: [
    { pos: "FW", profile: () => [{ stat: "shots", mean: between(2.2, 3.8) }, { stat: "shots_on_target", mean: between(0.9, 1.6) }] },
    { pos: "MF", profile: () => [{ stat: "shots", mean: between(1.2, 2.2) }, { stat: "shots_on_target", mean: between(0.4, 0.9) }] },
  ],
};

const rosters = new Map<string, { id: string; name: string; pos: string; profile: Profile }[]>();
for (const sport of Object.keys(teams) as Sport[]) {
  for (const t of teams[sport]) {
    rosters.set(
      t.id,
      ROSTER_TEMPLATES[sport].map((tpl, i) => ({
        id: `${t.id.replace(":t", ":p")}-${i}`,
        name: `${pick(FIRST)} ${pick(LAST)}`,
        pos: tpl.pos,
        profile: tpl.profile(),
      })),
    );
  }
}
const records = new Map<string, number>();
for (const ts of Object.values(teams)) for (const t of ts) records.set(t.id, Math.round(between(0.3, 0.72) * 1000) / 1000);

function inSeason(sport: Sport, day: string): boolean {
  const { month: m, day: d } = parseGameDay(day);
  const md = m * 100 + d;
  switch (sport) {
    case "nfl":
      return md >= 910 || md <= 210;
    case "nba":
      return md >= 1021 || md <= 615;
    case "nhl":
      return md >= 1007 || md <= 615;
    case "mlb":
      return md >= 326 && md <= 1031;
    case "soccer":
      return md >= 815 || md <= 524;
  }
}

function slate(sport: Sport, day: string): { hour: number; national?: boolean; playoff?: boolean }[] {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  const { month } = parseGameDay(day);
  const n = (a: number, b: number) => Math.floor(between(a, b + 1));
  switch (sport) {
    case "nfl":
      if (dow === 4 || dow === 1) return [{ hour: 20.25, national: true, playoff: month === 1 }];
      if (dow === 0)
        return [
          ...Array.from({ length: 8 }, () => ({ hour: 13 })),
          ...Array.from({ length: 4 }, () => ({ hour: 16.42 })),
          { hour: 20.33, national: true },
        ];
      return [];
    case "nba":
      return Array.from({ length: n(3, 9) }, () => ({ hour: pick([19, 19.5, 20, 21, 22]), national: rand() < 0.15 }));
    case "nhl":
      return Array.from({ length: n(2, 8) }, () => ({ hour: pick([19, 19.5, 20, 21, 22]) }));
    case "mlb":
      if (month === 10) return rand() < 0.7 ? [{ hour: pick([19.1, 20.1]), national: true, playoff: true }] : [];
      return Array.from({ length: n(6, 14) }, () => ({ hour: pick([13.1, 16.1, 18.7, 19.1, 20.1, 22.1]) }));
    case "soccer":
      if (dow === 6) return Array.from({ length: 6 }, () => ({ hour: pick([7.5, 10, 12.5]) }));
      if (dow === 0) return Array.from({ length: 3 }, () => ({ hour: pick([9, 11.5]) }));
      if (dow === 2 || dow === 3) return rand() < 0.4 ? [{ hour: 15 }, { hour: 15 }] : [];
      return [];
  }
}

function sampleFinal(stat: StatType, mean: number): number {
  if (mean < gameConfig.POISSON_MAX_MEAN) return poisson(mean);
  return Math.max(0, Math.round(normal(mean, gameConfig.STAT_STDDEV[stat])));
}

let seq = 0;
function makeGame(sport: Sport, day: string, slot: { hour: number; national?: boolean; playoff?: boolean }, used: Set<string>): SyntheticGame | null {
  const available = teams[sport].filter((t) => !used.has(t.id));
  if (available.length < 2) return null;
  const home = pick(available);
  const away = pick(available.filter((t) => t.id !== home.id));
  used.add(home.id);
  used.add(away.id);
  const startsAt = etTimeOnGameDay(day, Math.floor(slot.hour), Math.round((slot.hour % 1) * 60));
  const players: SyntheticPlayer[] = [];
  for (const team of [home, away]) {
    for (const p of rosters.get(team.id)!) {
      const props: SyntheticProp[] = p.profile.map((pr) => {
        const m = Math.max(0.3, pr.mean * between(0.92, 1.08));
        return { stat: pr.stat, mean: m, alternates: rand() < 0.7, final: sampleFinal(pr.stat, m) };
      });
      const r = rand();
      const player: SyntheticPlayer = {
        id: p.id,
        name: p.name,
        teamId: team.id,
        position: p.pos,
        props,
        participated: rand() > 0.02,
        injury: r < 0.05 ? "questionable" : r < 0.07 ? "probable" : undefined,
      };
      if (rand() < 0.02) player.injuryTimeline = [{ at: new Date(startsAt.getTime() - between(1, 8) * 3600000).toISOString(), status: "out" }];
      players.push(player);
    }
  }
  seq++;
  const spreadMax = { nfl: 10, nba: 12, nhl: 1.5, mlb: 1.5, soccer: 1.5 }[sport];
  return {
    id: `${sport}:fx${day.replace(/-/g, "")}-${seq}`,
    sport,
    league: sport === "soccer" ? "EPL" : sport.toUpperCase(),
    gameDay: day,
    home,
    away,
    startsAt: startsAt.toISOString(),
    nationalBroadcast: slot.national ?? false,
    isPlayoff: slot.playoff ?? false,
    spread: Math.round(between(-spreadMax, spreadMax) * 2) / 2,
    homeWinPct: records.get(home.id),
    awayWinPct: records.get(away.id),
    players,
  };
}

fs.mkdirSync(OUT, { recursive: true });
let total = 0;
for (let i = 0; i < DAYS; i++) {
  const day = addDays(START, i);
  const games: SyntheticGame[] = [];
  for (const sport of ["nfl", "nba", "nhl", "mlb", "soccer"] as Sport[]) {
    if (!inSeason(sport, day)) continue;
    const used = new Set<string>();
    for (const slot of slate(sport, day)) {
      const g = makeGame(sport, day, slot, used);
      if (g) games.push(g);
    }
  }
  const file: FixtureFile = { gameDay: day, recordedWith: "synthetic (scripts/make-fixtures.ts)", calls: buildCalls(games) };
  fs.writeFileSync(path.join(OUT, `${day}.json`), JSON.stringify(file));
  total += games.length;
}
console.log(`Wrote ${DAYS} days (${total} games) to ${OUT}`);
