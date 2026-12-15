import { describe, expect, it } from "vitest";
import { PERIODS, periodKeyFor, seasonKey } from "@/lib/leaderboard";

describe("leaderboard periods", () => {
  it("starts a new season on the first of every month", () => {
    expect(seasonKey("2026-12-01")).toBe("2026-12");
    expect(seasonKey("2026-12-31")).toBe("2026-12");
    expect(seasonKey("2027-01-01")).toBe("2027-01");
  });

  it("builds week, season and all-time boards only", () => {
    expect(PERIODS).toEqual(["week", "season", "all"]);
    expect(periodKeyFor("season", "2026-12-15")).toBe("2026-12");
    expect(periodKeyFor("all", "2026-12-15")).toBe("all");
  });
});
