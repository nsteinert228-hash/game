/**
 * Season simulation (spec section 12). Uses the real scoring module and
 * config, so changing config/game.ts changes the output.
 *
 *   npm run simulate -- [--users 20000] [--days 180] [--season-days 30] [--seed 1]
 *
 * Streaks reset every season (a calendar month, modelled as --season-days
 * cards). Scores reported are the mean points per season, since each season
 * is its own competition.
 */
import { gameConfig } from "@/config/game";
import { applyOutcome, INITIAL_STREAK_STATE, isSafeStopAllowed, startSeason, tierFor, type StreakState } from "@/lib/scoring";

const args = process.argv.slice(2);
const arg = (name: string, def: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const USERS = arg("users", 20000);
const DAYS = arg("days", 180);
const SEASON_DAYS = arg("season-days", 30);
const SEASONS = Math.max(1, Math.round(DAYS / SEASON_DAYS));
let seed = arg("seed", 1) >>> 0;

// Mulberry32: fast deterministic PRNG.
function rand(): number {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const prob = new Map(gameConfig.STOPS.map((s) => [s.multiplier, s.targetProbability]));
const SAFE = gameConfig.STOPS.find((s) => s.isSafe)?.multiplier;
const tierThreshold = (tier: number) => (tier - 1) * gameConfig.STEPS_PER_TIER;

type Strategy = { name: string; choose: (s: StreakState) => number };

/** Fall back from the safe stop when the parking rule forbids it. */
const legal = (m: number, s: StreakState, fallback = gameConfig.MAIN_MULTIPLIER) =>
  m === SAFE && !isSafeStopAllowed(s.consecutiveSafePicks) ? fallback : m;

const strategies: Strategy[] = [
  ...gameConfig.STOPS.map((stop) => ({
    name: `always ${stop.multiplier}x`,
    choose: (s: StreakState) => legal(stop.multiplier, s),
  })),
  ...[2, 3, 4, 5].map((target) => ({
    name: `build at 1x to tier ${target}, then hold with ${SAFE}x`,
    choose: (s: StreakState) => (tierFor(s.streakSteps) >= target ? legal(SAFE ?? 1, s) : 1),
  })),
  ...[2, 3].map((target) => ({
    name: `build at 1x to tier ${target}, then swing 5x`,
    choose: (s: StreakState) => (tierFor(s.streakSteps) >= target ? 5 : 1),
  })),
  ...[2, 3, 4, 5].flatMap(m => [2, 3].map((target) => ({
    name: `build at ${m}x to tier ${target}, then play 1x`,
    choose: (s: StreakState) => (s.streakSteps >= tierThreshold(target) ? 1 : m),
  }))),
];

function percentile(sorted: Float64Array, p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

console.log(`Config ${gameConfig.CONFIG_VERSION}: ${USERS} users x ${DAYS} days per strategy, seasons of ${SEASON_DAYS} cards (points per season)\n`);
const rows: { name: string; mean: number; p90: number; p99: number }[] = [];
for (const strat of strategies) {
  const totals = new Float64Array(USERS);
  for (let u = 0; u < USERS; u++) {
    let s: StreakState = { ...INITIAL_STREAK_STATE };
    let points = 0;
    for (let d = 0; d < DAYS; d++) {
      if (d > 0 && d % SEASON_DAYS === 0) s = startSeason(s);
      const m = strat.choose(s);
      const hit = rand() < prob.get(m)!;
      const r = applyOutcome(s, { kind: hit ? "hit" : "miss", multiplier: m });
      points += r.points;
      s = r.after;
    }
    totals[u] = points / SEASONS;
  }
  totals.sort();
  const mean = totals.reduce((a, b) => a + b, 0) / USERS;
  rows.push({ name: strat.name, mean, p90: percentile(totals, 0.9), p99: percentile(totals, 0.99) });
}

const base = rows.find((r) => r.name === `always ${gameConfig.MAIN_MULTIPLIER}x`)!.mean;
const w = Math.max(...rows.map((r) => r.name.length));
console.log(`${"strategy".padEnd(w)}  ${"mean".padStart(8)}  ${"p90".padStart(8)}  ${"p99".padStart(8)}  vs 1x`);
for (const r of rows) {
  const rel = ((r.mean / base - 1) * 100).toFixed(1);
  console.log(
    `${r.name.padEnd(w)}  ${r.mean.toFixed(0).padStart(8)}  ${r.p90.toFixed(0).padStart(8)}  ${r.p99.toFixed(0).padStart(8)}  ${rel.padStart(5)}%`,
  );
}
const worst = rows.reduce((a, b) => (b.mean > a.mean ? b : a));
const edge = (worst.mean / base - 1) * 100;
console.log(`\nBest strategy: ${worst.name} (${edge.toFixed(1)}% vs always 1x)`);
if (edge > 10) {
  console.log("WARNING: a strategy beats always-1x by more than 10%.");
  process.exitCode = 1;
}
