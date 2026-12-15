/**
 * Deriving slider lines from sportsbook odds (spec 2.2 and 2.3).
 * Pure functions only: no I/O.
 */
import { gameConfig, type GameConfig, type StatType } from "@/config/game";

export interface PropLine {
  line: number;
  /** American odds for the over, or null when that side is not priced. */
  overPrice: number | null;
  /** American odds for the under, or null when that side is not priced. */
  underPrice: number | null;
  /** True when the feed marks this as the book's main line. */
  isMain?: boolean;
  /** Sportsbook identifier, when the feed returns several books. */
  book?: string;
  /** When the feed last updated this price (ISO). */
  updatedAt?: string;
}

export type StopSource = "feed" | "modelled" | "manual";

export interface BuiltStop {
  multiplier: number;
  line: number;
  fairProbability: number;
  source: StopSource;
  targetProbability: number;
}

export interface FairLine {
  line: number;
  pOver: number;
  sides: "both" | "over" | "under";
  books: number;
}

export interface BuildStopsResult {
  stops: BuiltStop[];
  mainLine: number;
  mainFairProbability: number;
  overround: number;
  /** Number of distinct lines the feed returned. */
  feedLineCount: number;
  fairLines: FairLine[];
  model: { kind: "poisson"; lambda: number } | { kind: "normal"; mean: number; sd: number };
  dropped: { multiplier: number; line: number; reason: string }[];
}

// ---------------------------------------------------------------------------
// Odds maths

export function americanToImplied(odds: number): number {
  if (!Number.isFinite(odds) || odds === 0 || (odds > -100 && odds < 100)) {
    throw new Error(`Invalid American odds: ${odds}`);
  }
  return odds > 0 ? 100 / (odds + 100) : -odds / (-odds + 100);
}

/** Round to the nearest half point (x.5) so there are no ties. */
export function roundToHalfPoint(x: number): number {
  return Math.floor(x) + 0.5;
}

export function isHalfPoint(x: number): boolean {
  return Math.abs(x - Math.floor(x) - 0.5) < 1e-9;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Lower median: always an element of the list (keeps lines on posted values). */
function lowerMedian(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
}

// Standard normal CDF (Abramowitz-Stegun 7.1.26 via erf).
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z / Math.SQRT2));
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

// Inverse standard normal CDF (Acklam's algorithm).
export function normalInv(p: number): number {
  if (p <= 0 || p >= 1) throw new Error(`normalInv domain: ${p}`);
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let q: number, r: number;
  if (p < pl) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5;
  r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** P(X > k + 0.5) = P(X >= k + 1) for X ~ Poisson(lambda). */
export function poissonOver(line: number, lambda: number): number {
  const k = Math.floor(line); // over k.5 means at least k+1
  let term = Math.exp(-lambda);
  let cdf = term;
  for (let i = 1; i <= k; i++) {
    term *= lambda / i;
    cdf += term;
  }
  return Math.max(0, Math.min(1, 1 - cdf));
}

export function fitPoisson(mainLine: number, pOver: number): number {
  let lo = 1e-4;
  let hi = 200;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (poissonOver(mainLine, mid) < pOver) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------------------
// Feed normalisation

function mainLineOf(lines: PropLine[]): PropLine | undefined {
  const flagged = lines.find((l) => l.isMain && l.overPrice != null && l.underPrice != null);
  if (flagged) return flagged;
  const twoSided = lines.filter((l) => l.overPrice != null && l.underPrice != null);
  let best: PropLine | undefined;
  let bestDist = Infinity;
  for (const l of twoSided) {
    const io = americanToImplied(l.overPrice!);
    const iu = americanToImplied(l.underPrice!);
    const dist = Math.abs(io / (io + iu) - 0.5);
    if (dist < bestDist) {
      best = l;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * De-vig every posted line. With several books, each book is de-vigged against
 * its own main line, then the fair probability per line is the median across
 * books, and the consensus main line is the (lower) median of book main lines.
 */
export function normaliseFeed(input: PropLine[]): {
  fairLines: FairLine[];
  mainLine: number;
  mainFairProbability: number;
  overround: number;
} {
  const valid = input.filter((l) => Number.isFinite(l.line) && (l.overPrice != null || l.underPrice != null));
  if (valid.length === 0) throw new Error("No priced lines");

  const byBook = new Map<string, PropLine[]>();
  for (const l of valid) {
    const key = l.book ?? "_";
    if (!byBook.has(key)) byBook.set(key, []);
    byBook.get(key)!.push(l);
  }

  const perLine = new Map<number, { ps: number[]; sides: Set<FairLine["sides"]> }>();
  const mains: number[] = [];
  const overrounds: number[] = [];

  for (const lines of byBook.values()) {
    const main = mainLineOf(lines);
    if (!main) continue; // a book with no two-sided line cannot be de-vigged
    const overround = americanToImplied(main.overPrice!) + americanToImplied(main.underPrice!);
    mains.push(main.line);
    overrounds.push(overround);
    for (const l of lines) {
      let p: number;
      let sides: FairLine["sides"];
      if (l.overPrice != null && l.underPrice != null) {
        const io = americanToImplied(l.overPrice);
        const iu = americanToImplied(l.underPrice);
        p = io / (io + iu);
        sides = "both";
      } else if (l.overPrice != null) {
        p = americanToImplied(l.overPrice) / overround;
        sides = "over";
      } else {
        p = 1 - americanToImplied(l.underPrice!) / overround;
        sides = "under";
      }
      p = Math.max(0.0001, Math.min(0.9999, p));
      if (!perLine.has(l.line)) perLine.set(l.line, { ps: [], sides: new Set() });
      const entry = perLine.get(l.line)!;
      entry.ps.push(p);
      entry.sides.add(sides);
    }
  }
  if (mains.length === 0) throw new Error("No two-sided main line in feed");

  const fairLines: FairLine[] = [...perLine.entries()]
    .map(([line, e]) => ({
      line,
      pOver: median(e.ps),
      sides: (e.sides.has("both") ? "both" : e.sides.has("over") ? "over" : "under") as FairLine["sides"],
      books: e.ps.length,
    }))
    .sort((a, b) => a.line - b.line);

  const mainLine = lowerMedian(mains);
  const main = fairLines.find((f) => f.line === mainLine)!;
  return { fairLines, mainLine, mainFairProbability: main.pOver, overround: median(overrounds) };
}

// ---------------------------------------------------------------------------
// Fallback distribution

type Model = BuildStopsResult["model"];

export function fitModel(stat: StatType, mainLine: number, pOver: number, config: GameConfig = gameConfig): Model {
  if (mainLine < config.POISSON_MAX_MEAN) {
    return { kind: "poisson", lambda: fitPoisson(mainLine, pOver) };
  }
  const sd = config.STAT_STDDEV[stat];
  return { kind: "normal", mean: mainLine - sd * normalInv(1 - pOver), sd };
}

export function modelOver(model: Model, line: number): number {
  return model.kind === "poisson" ? poissonOver(line, model.lambda) : 1 - normalCdf((line - model.mean) / model.sd);
}

/** The half-point line whose modelled over-probability is closest to the target. */
export function modelLineFor(model: Model, target: number): { line: number; p: number } | null {
  if (model.kind === "poisson") {
    let best: { line: number; p: number } | null = null;
    for (let k = 0; k < 400; k++) {
      const line = k + 0.5;
      const p = poissonOver(line, model.lambda);
      if (!best || Math.abs(p - target) < Math.abs(best.p - target)) best = { line, p };
      if (p < target / 4) break;
    }
    return best;
  }
  const raw = model.mean + model.sd * normalInv(1 - target);
  const candidates = [roundToHalfPoint(raw), roundToHalfPoint(raw) - 1, roundToHalfPoint(raw) + 1].filter((l) => l >= 0.5);
  if (candidates.length === 0) return null;
  let best = { line: candidates[0], p: modelOver(model, candidates[0]) };
  for (const line of candidates) {
    const p = modelOver(model, line);
    if (Math.abs(p - target) < Math.abs(best.p - target)) best = { line, p };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Stop building

function selectFromFeed(
  fair: FairLine[],
  target: number,
  tolerance: number,
): { line: number; p: number } | null {
  if (fair.length === 0) return null;
  let closest = fair[0];
  for (const f of fair) if (Math.abs(f.pOver - target) < Math.abs(closest.pOver - target)) closest = f;
  if (Math.abs(closest.pOver - target) <= tolerance) return { line: closest.line, p: closest.pOver };

  // Interpolate between neighbouring lines that bracket the target.
  for (let i = 0; i < fair.length - 1; i++) {
    const a = fair[i];
    const b = fair[i + 1];
    if (a.pOver >= target && b.pOver <= target && a.pOver !== b.pOver) {
      const raw = a.line + ((a.pOver - target) / (a.pOver - b.pOver)) * (b.line - a.line);
      const line = roundToHalfPoint(raw);
      const posted = fair.find((f) => f.line === line);
      if (posted) return { line, p: posted.pOver };
      const lo = [...fair].reverse().find((f) => f.line < line) ?? a;
      const hi = fair.find((f) => f.line > line) ?? b;
      const p = lo.line === hi.line ? lo.pOver : lo.pOver + ((line - lo.line) / (hi.line - lo.line)) * (hi.pOver - lo.pOver);
      return { line, p };
    }
  }
  return null; // target outside the posted range
}

/**
 * Build slider stops from a player prop feed (main line plus any alternates).
 * Stops are returned in ascending multiplier order.
 */
export function buildStops(
  feed: PropLine[],
  stat: StatType,
  config: GameConfig = gameConfig,
): BuildStopsResult {
  const { fairLines, mainLine, mainFairProbability, overround } = normaliseFeed(feed);
  const model = fitModel(stat, mainLine, mainFairProbability, config);
  const hasAlternates = fairLines.length > 1;
  const dropped: BuildStopsResult["dropped"] = [];

  const candidates: BuiltStop[] = [];
  for (const stop of config.STOPS) {
    if (stop.multiplier === config.MAIN_MULTIPLIER) {
      candidates.push({
        multiplier: stop.multiplier,
        line: mainLine,
        fairProbability: mainFairProbability,
        source: "feed",
        targetProbability: stop.targetProbability,
      });
      continue;
    }
    const fromFeed = hasAlternates ? selectFromFeed(fairLines, stop.targetProbability, config.LINE_MATCH_TOLERANCE) : null;
    const chosen = fromFeed
      ? { ...fromFeed, source: "feed" as const }
      : (() => {
          const m = modelLineFor(model, stop.targetProbability);
          return m ? { ...m, source: "modelled" as const } : null;
        })();
    if (!chosen) {
      dropped.push({ multiplier: stop.multiplier, line: NaN, reason: "no line" });
      continue;
    }
    if (chosen.line < 0.5) {
      dropped.push({ multiplier: stop.multiplier, line: chosen.line, reason: "line below 0.5" });
      continue;
    }
    candidates.push({
      multiplier: stop.multiplier,
      line: chosen.line,
      fairProbability: chosen.p,
      source: chosen.source,
      targetProbability: stop.targetProbability,
    });
  }

  // Collapse duplicate lines: keep the stop whose target is closer (1x always wins).
  const byLine = new Map<number, BuiltStop>();
  for (const c of candidates) {
    const existing = byLine.get(c.line);
    if (!existing) {
      byLine.set(c.line, c);
      continue;
    }
    const keepNew =
      c.multiplier === config.MAIN_MULTIPLIER ||
      (existing.multiplier !== config.MAIN_MULTIPLIER &&
        Math.abs(c.targetProbability - c.fairProbability) < Math.abs(existing.targetProbability - existing.fairProbability));
    const loser = keepNew ? existing : c;
    dropped.push({ multiplier: loser.multiplier, line: loser.line, reason: "duplicate line" });
    if (keepNew) byLine.set(c.line, c);
  }

  // Enforce strictly increasing lines and strictly decreasing probabilities.
  const sorted = [...byLine.values()].sort((a, b) => a.multiplier - b.multiplier);
  const stops: BuiltStop[] = [];
  const mainIdx = sorted.findIndex((s) => s.multiplier === config.MAIN_MULTIPLIER);
  // Walk outwards from the main line so the 1x stop always survives.
  const kept = new Set<number>([mainIdx]);
  for (let i = mainIdx - 1; i >= 0; i--) {
    const next = sorted[[...kept].filter((k) => k > i).sort((a, b) => a - b)[0]];
    if (sorted[i].line < next.line && sorted[i].fairProbability > next.fairProbability) kept.add(i);
    else dropped.push({ multiplier: sorted[i].multiplier, line: sorted[i].line, reason: "not monotonic" });
  }
  for (let i = mainIdx + 1; i < sorted.length; i++) {
    const prev = sorted[[...kept].filter((k) => k < i).sort((a, b) => b - a)[0]];
    if (sorted[i].line > prev.line && sorted[i].fairProbability < prev.fairProbability) kept.add(i);
    else dropped.push({ multiplier: sorted[i].multiplier, line: sorted[i].line, reason: "not monotonic" });
  }
  for (let i = 0; i < sorted.length; i++) if (kept.has(i)) stops.push(sorted[i]);

  return {
    stops,
    mainLine,
    mainFairProbability,
    overround,
    feedLineCount: fairLines.length,
    fairLines,
    model,
    dropped,
  };
}

/** Stops typed in by an admin. Fair probability is unknown. */
export function manualStops(entries: { multiplier: number; line: number }[]): Omit<BuiltStop, "targetProbability">[] {
  return [...entries]
    .sort((a, b) => a.multiplier - b.multiplier)
    .map((e) => ({ multiplier: e.multiplier, line: e.line, fairProbability: NaN, source: "manual" as const }));
}
