import { describe, expect, it } from "vitest";
import { gameConfig, type GameConfig } from "@/config/game";
import {
  INITIAL_STREAK_STATE,
  applyOutcome,
  consecutiveSafeFromHistory,
  isHit,
  isSafeStopAllowed,
  pointsForHit,
  previewPick,
  replay,
  stepsToNextTier,
  tierFor,
  type CardOutcome,
  type StreakState,
} from "@/lib/scoring";

const state = (over: Partial<StreakState> = {}): StreakState => ({ ...INITIAL_STREAK_STATE, ...over });
const MULTS = gameConfig.STOPS.map((s) => s.multiplier);

describe("tierFor", () => {
  it("maps streak steps to tiers every 3 steps", () => {
    expect([0, 1, 2].map((s) => tierFor(s))).toEqual([1, 1, 1]);
    expect([3, 4, 5].map((s) => tierFor(s))).toEqual([2, 2, 2]);
    expect(tierFor(6)).toBe(3);
    expect(tierFor(9)).toBe(4);
    expect(tierFor(12)).toBe(5);
  });
  it("caps at MAX_TIER", () => {
    expect(tierFor(15)).toBe(5);
    expect(tierFor(1000)).toBe(5);
  });
  it("reports steps to the next tier", () => {
    expect(stepsToNextTier(0)).toBe(3);
    expect(stepsToNextTier(4)).toBe(2);
    expect(stepsToNextTier(12)).toBeNull();
  });
});

describe("points on a hit, for every stop at every tier", () => {
  for (let tier = 1; tier <= gameConfig.MAX_TIER; tier++) {
    for (const m of MULTS) {
      it(`${m}x at tier ${tier} = ${100 * m * tier}`, () => {
        const steps = (tier - 1) * gameConfig.STEPS_PER_TIER;
        const r = applyOutcome(state({ streakSteps: steps }), { kind: "hit", multiplier: m });
        expect(r.tierAtPick).toBe(tier);
        expect(r.points).toBe(100 * m * tier);
        expect(pointsForHit(m, tier)).toBe(100 * m * tier);
      });
    }
  }
  it("uses the tier held before the pick was settled", () => {
    // 2 steps (tier 1) + a 3x hit (+2 steps -> tier 2): scored at tier 1.
    const r = applyOutcome(state({ streakSteps: 2 }), { kind: "hit", multiplier: 3 });
    expect(r.tierAtPick).toBe(1);
    expect(r.points).toBe(300);
    expect(r.after.streakSteps).toBe(4);
    expect(tierFor(r.after.streakSteps)).toBe(2);
  });
});

describe("streak transitions", () => {
  it("a hit adds up to three steps", () => {
    for (const m of [1, 2, 3, 4, 5]) {
      const r = applyOutcome(state({ streakSteps: 4 }), { kind: "hit", multiplier: m });
      expect(r.after.streakSteps).toBe(4 + (m === 5 ? 3 : Math.min(2, m)));
    }
  });
  it("only the 0.5x stop gives no step", () => {
    expect(gameConfig.STOPS.map((s) => [s.multiplier, s.streakSteps])).toEqual([[0.5, 0], [1, 1], [2, 2], [3, 2], [4, 2], [5, 3]]);
  });
  it("a 0.5x hit protects but does not advance the streak", () => {
    const r = applyOutcome(state({ streakSteps: 7, currentHitStreak: 3 }), { kind: "hit", multiplier: 0.5 });
    expect(r.after.streakSteps).toBe(7);
    expect(r.after.currentHitStreak).toBe(4);
    expect(r.points).toBe(100 * 0.5 * 3);
  });
  it("a miss at any stop resets the streak and scores 0", () => {
    for (const m of MULTS) {
      const r = applyOutcome(state({ streakSteps: 11, currentHitStreak: 6, bestStreakSteps: 11 }), { kind: "miss", multiplier: m });
      expect(r.points).toBe(0);
      expect(r.after.streakSteps).toBe(0);
      expect(r.after.currentHitStreak).toBe(0);
      expect(r.after.bestStreakSteps).toBe(11);
    }
  });
  it("no pick leaves the streak unchanged", () => {
    const s = state({ streakSteps: 5, bestStreakSteps: 5, currentHitStreak: 2, consecutiveSafePicks: 1 });
    const r = applyOutcome(s, { kind: "none" });
    expect(r.after).toEqual(s);
    expect(r.points).toBe(0);
  });
  it("a missed day resets when MISSED_DAY_RESETS_STREAK is on", () => {
    const cfg: GameConfig = { ...gameConfig, MISSED_DAY_RESETS_STREAK: true };
    const r = applyOutcome(state({ streakSteps: 5, currentHitStreak: 2 }), { kind: "none" }, cfg);
    expect(r.after.streakSteps).toBe(0);
    expect(r.after.currentHitStreak).toBe(0);
  });
  it("a void leaves streak and parking counter unchanged with 0 points", () => {
    const s = state({ streakSteps: 5, bestStreakSteps: 5, currentHitStreak: 2, consecutiveSafePicks: 2 });
    const r = applyOutcome(s, { kind: "void", multiplier: 0.5 });
    expect(r.after).toEqual(s);
    expect(r.points).toBe(0);
  });
  it("tracks best streak steps", () => {
    const { state: s } = replay([
      { kind: "hit", multiplier: 5 },
      { kind: "hit", multiplier: 5 },
      { kind: "miss", multiplier: 1 },
      { kind: "hit", multiplier: 1 },
    ]);
    expect(s.bestStreakSteps).toBe(6);
    expect(s.streakSteps).toBe(1);
  });
  it("caps the tier while steps keep growing", () => {
    const outcomes: CardOutcome[] = Array.from({ length: 15 }, () => ({ kind: "hit", multiplier: 5 }));
    const { scored, state: s } = replay(outcomes);
    expect(s.streakSteps).toBe(45);
    expect(scored.map((x) => x.tierAtPick)).toEqual([1, 2, 3, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]);
    expect(scored[14].points).toBe(2500);
  });
});

describe("parking rule", () => {
  it("allows the safe stop until MAX_CONSECUTIVE_SAFE consecutive safe picks", () => {
    expect(isSafeStopAllowed(0)).toBe(true);
    expect(isSafeStopAllowed(1)).toBe(true);
    expect(isSafeStopAllowed(2)).toBe(false);
  });
  it("counts consecutive safe picks across hits and misses, resets on other stops", () => {
    let s = state();
    s = applyOutcome(s, { kind: "hit", multiplier: 0.5 }).after;
    expect(s.consecutiveSafePicks).toBe(1);
    s = applyOutcome(s, { kind: "miss", multiplier: 0.5 }).after;
    expect(s.consecutiveSafePicks).toBe(2);
    expect(isSafeStopAllowed(s.consecutiveSafePicks)).toBe(false);
    s = applyOutcome(s, { kind: "none" }).after;
    expect(s.consecutiveSafePicks).toBe(2);
    s = applyOutcome(s, { kind: "void", multiplier: 1 }).after;
    expect(s.consecutiveSafePicks).toBe(2);
    s = applyOutcome(s, { kind: "miss", multiplier: 1 }).after;
    expect(s.consecutiveSafePicks).toBe(0);
  });
  it("derives the counter from played history", () => {
    expect(consecutiveSafeFromHistory([])).toBe(0);
    expect(consecutiveSafeFromHistory([0.5, 1, 0.5, 0.5])).toBe(2);
    expect(consecutiveSafeFromHistory([0.5, 0.5, 2])).toBe(0);
  });
  it("respects a changed MAX_CONSECUTIVE_SAFE", () => {
    const cfg: GameConfig = { ...gameConfig, MAX_CONSECUTIVE_SAFE: 3 };
    expect(isSafeStopAllowed(2, cfg)).toBe(true);
    expect(isSafeStopAllowed(3, cfg)).toBe(false);
  });
});

describe("helpers", () => {
  it("hit requires strictly greater than the line", () => {
    expect(isHit(27.5, 28)).toBe(true);
    expect(isHit(27.5, 27)).toBe(false);
  });
  it("previews points and streak effect", () => {
    const p = previewPick({ streakSteps: 5 }, 3);
    expect(p).toMatchObject({ tier: 2, points: 600, streakStepsOnHit: 7, tierOnHit: 3, streakStepsOnMiss: 0, tierOnMiss: 1 });
  });
  it("replay is deterministic", () => {
    const outcomes: CardOutcome[] = [
      { kind: "hit", multiplier: 1 },
      { kind: "hit", multiplier: 2 },
      { kind: "none" },
      { kind: "hit", multiplier: 3 },
      { kind: "void" },
      { kind: "hit", multiplier: 0.5 },
      { kind: "miss", multiplier: 5 },
    ];
    expect(replay(outcomes)).toEqual(replay(outcomes));
    expect(replay(outcomes).state.totalPoints).toBe(100 + 200 + 600 + 100);
  });
});
