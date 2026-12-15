import { describe, expect, it } from "vitest";
import { PERIODS, periodKeyFor, seasonKey } from "@/lib/leaderboard";
import { seasonStartDay } from "@/lib/gameday";
import { INITIAL_STREAK_STATE, startSeason } from "@/lib/scoring";

describe("seasons", () => {
  it("starts a new season on the first of every month", () => {
    expect(seasonKey("2026-12-01")).toBe("2026-12");
    expect(seasonKey("2026-12-31")).toBe("2026-12");
    expect(seasonKey("2027-01-01")).toBe("2027-01");
    expect(seasonStartDay("2026-12-15")).toBe("2026-12-01");
  });

  it("has a single monthly leaderboard", () => {
    expect(PERIODS).toEqual(["season"]);
    expect(periodKeyFor("season", "2026-12-15")).toBe("2026-12");
  });

  it("resets the whole streak state at a season boundary", () => {
    const s = { streakSteps: 9, currentHitStreak: 6, bestStreakSteps: 12, consecutiveSafePicks: 2, totalPoints: 4200 };
    expect(startSeason(s)).toEqual(INITIAL_STREAK_STATE);
  });
});
