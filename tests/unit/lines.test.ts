import { describe, expect, it } from "vitest";
import {
  americanToImplied,
  buildStops,
  fitPoisson,
  normalCdf,
  normalInv,
  normaliseFeed,
  poissonOver,
  roundToHalfPoint,
  type PropLine,
} from "@/lib/lines";

const over = (line: number, overPrice: number): PropLine => ({ line, overPrice, underPrice: null });

/** NBA points: main 27.5 at -110/-110 plus one-sided alternate overs. */
const NBA_POINTS: PropLine[] = [
  { line: 27.5, overPrice: -110, underPrice: -110, isMain: true },
  over(18.5, -800),
  over(19.5, -600),
  over(22.5, -250),
  over(24.5, -175),
  over(29.5, 130),
  over(31.5, 190),
  over(32.5, 230),
  over(33.5, 270),
  over(35.5, 380),
  over(36.5, 450),
  over(37.5, 520),
  over(38.5, 600),
  over(39.5, 700),
  over(40.5, 800),
];

/** Soccer shots on target: low-count stat with few alternates. */
const SOCCER_SOT: PropLine[] = [
  { line: 0.5, overPrice: -150, underPrice: 120, isMain: true },
  over(1.5, 250),
  over(2.5, 700),
];

describe("odds maths", () => {
  it("converts American odds to implied probability", () => {
    expect(americanToImplied(-110)).toBeCloseTo(0.5238, 4);
    expect(americanToImplied(150)).toBeCloseTo(0.4, 6);
    expect(americanToImplied(-200)).toBeCloseTo(2 / 3, 6);
    expect(() => americanToImplied(50)).toThrow();
  });
  it("rounds to the nearest half point", () => {
    expect(roundToHalfPoint(27.2)).toBe(27.5);
    expect(roundToHalfPoint(26.9)).toBe(26.5);
    expect(roundToHalfPoint(27.5)).toBe(27.5);
    expect(roundToHalfPoint(0.1)).toBe(0.5);
  });
  it("normal CDF and inverse agree", () => {
    for (const p of [0.01, 0.1, 0.25, 0.5, 0.85, 0.99]) expect(normalCdf(normalInv(p))).toBeCloseTo(p, 5);
  });
  it("fits a Poisson to an over probability", () => {
    const lambda = fitPoisson(1.5, 0.5);
    expect(poissonOver(1.5, lambda)).toBeCloseTo(0.5, 6);
  });
});

describe("de-vigging", () => {
  it("normalises two-sided lines", () => {
    const { fairLines, mainLine, mainFairProbability, overround } = normaliseFeed([
      { line: 24.5, overPrice: -130, underPrice: 100 },
    ]);
    expect(mainLine).toBe(24.5);
    const io = 130 / 230;
    expect(mainFairProbability).toBeCloseTo(io / (io + 0.5), 6);
    expect(overround).toBeCloseTo(io + 0.5, 6);
    expect(fairLines).toHaveLength(1);
  });
  it("divides one-sided prices by the main-line overround", () => {
    const { fairLines, overround } = normaliseFeed(NBA_POINTS);
    expect(overround).toBeCloseTo(2 * americanToImplied(-110), 6);
    const l = fairLines.find((f) => f.line === 33.5)!;
    expect(l.pOver).toBeCloseTo(americanToImplied(270) / overround, 6);
    expect(l.sides).toBe("over");
  });
  it("handles under-only alternates", () => {
    const { fairLines, overround } = normaliseFeed([
      { line: 20.5, overPrice: -110, underPrice: -110 },
      { line: 25.5, overPrice: null, underPrice: -200 },
    ]);
    expect(fairLines.find((f) => f.line === 25.5)!.pOver).toBeCloseTo(1 - americanToImplied(-200) / overround, 6);
  });
  it("builds a consensus main line across books", () => {
    const { mainLine, fairLines } = normaliseFeed([
      { book: "a", line: 26.5, overPrice: -110, underPrice: -110 },
      { book: "b", line: 27.5, overPrice: -110, underPrice: -110 },
      { book: "c", line: 27.5, overPrice: -115, underPrice: -105 },
    ]);
    expect(mainLine).toBe(27.5);
    expect(fairLines.find((f) => f.line === 27.5)!.books).toBe(2);
  });
});

describe("stop selection (NBA points, high-count)", () => {
  const r = buildStops(NBA_POINTS, "points");
  it("uses the main line for 1x", () => {
    const one = r.stops.find((s) => s.multiplier === 1)!;
    expect(one.line).toBe(27.5);
    expect(one.fairProbability).toBeCloseTo(0.5, 6);
    expect(one.source).toBe("feed");
  });
  it("picks the posted line closest to each target", () => {
    expect(r.stops.map((s) => [s.multiplier, s.line])).toEqual([
      [0.5, 18.5],
      [1, 27.5],
      [2, 33.5],
      [3, 36.5],
      [4, 39.5],
      [5, 40.5],
    ]);
    expect(r.stops.every((s) => s.source === "feed")).toBe(true);
    expect(r.feedLineCount).toBe(15);
  });
  it("lines strictly increase and probabilities strictly decrease", () => {
    for (let i = 1; i < r.stops.length; i++) {
      expect(r.stops[i].line).toBeGreaterThan(r.stops[i - 1].line);
      expect(r.stops[i].fairProbability).toBeLessThan(r.stops[i - 1].fairProbability);
    }
  });
  it("all lines are half points", () => {
    for (const s of r.stops) expect(s.line % 1).toBe(0.5);
  });
  it("interpolates between neighbouring lines and rounds to a half point", () => {
    const sparse = buildStops(
      [{ line: 27.5, overPrice: -110, underPrice: -110 }, over(30.5, 150), over(35.5, 380), over(38.5, 600), over(40.5, 800), over(21.5, -500)],
      "points",
    );
    const two = sparse.stops.find((s) => s.multiplier === 2)!;
    expect(two.line).toBe(34.5);
    expect(two.source).toBe("feed");
    const lo = americanToImplied(150) / (2 * americanToImplied(-110));
    const hi = americanToImplied(380) / (2 * americanToImplied(-110));
    expect(two.fairProbability).toBeCloseTo(lo + (4 / 5) * (hi - lo), 6);
  });
  it("models stops outside the posted range", () => {
    const short = buildStops([{ line: 27.5, overPrice: -110, underPrice: -110 }, over(31.5, 190)], "points");
    expect(short.stops.find((s) => s.multiplier === 5)!.source).toBe("modelled");
  });
});

describe("stop selection (soccer shots on target, low-count)", () => {
  const r = buildStops(SOCCER_SOT, "shots_on_target");
  it("collapses duplicate lines, keeping the closer target", () => {
    expect(r.stops.map((s) => [s.multiplier, s.line])).toEqual([
      [1, 0.5],
      [2, 1.5],
      [4, 2.5],
    ]);
    const reasons = r.dropped.map((d) => `${d.multiplier}:${d.reason}`);
    expect(reasons).toContain("0.5:duplicate line");
    expect(reasons).toContain("3:duplicate line");
    expect(reasons).toContain("5:duplicate line");
  });
  it("always keeps 1x and at least 3 stops here", () => {
    expect(r.stops.some((s) => s.multiplier === 1)).toBe(true);
    expect(r.stops.length).toBeGreaterThanOrEqual(3);
  });
});

describe("fallback model (no alternate lines)", () => {
  it("normal model for high-count stats", () => {
    const r = buildStops([{ line: 27.5, overPrice: -110, underPrice: -110 }], "points");
    expect(r.model.kind).toBe("normal");
    expect(r.stops.map((s) => [s.multiplier, s.line])).toEqual([
      [0.5, 19.5],
      [1, 27.5],
      [2, 32.5],
      [3, 34.5],
      [4, 36.5],
      [5, 37.5],
    ]);
    expect(r.stops.filter((s) => s.multiplier !== 1).every((s) => s.source === "modelled")).toBe(true);
    expect(r.stops.find((s) => s.multiplier === 2)!.fairProbability).toBeCloseTo(1 - normalCdf(5 / 7.5), 3);
  });
  it("Poisson model for count stats under 10", () => {
    const r = buildStops([{ line: 1.5, overPrice: -120, underPrice: 100 }], "shots");
    expect(r.model.kind).toBe("poisson");
    expect(r.stops.map((s) => [s.multiplier, s.line])).toEqual([
      [0.5, 0.5],
      [1, 1.5],
      [2, 2.5],
      [5, 3.5],
    ]);
    const lambda = (r.model as { lambda: number }).lambda;
    expect(r.stops[0].fairProbability).toBeCloseTo(poissonOver(0.5, lambda), 9);
  });
  it("drops stops that would fall below 0.5", () => {
    const r = buildStops([{ line: 0.5, overPrice: -110, underPrice: -110 }], "shots_on_target");
    expect(r.stops.every((s) => s.line >= 0.5)).toBe(true);
    expect(r.stops.find((s) => s.multiplier === 0.5)).toBeUndefined();
  });
});
