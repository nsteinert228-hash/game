import { describe, expect, it } from "vitest";
import {
  addDays,
  etTimeOnGameDay,
  gameDayEnd,
  gameDayFor,
  gameDayStart,
  isoWeekKey,
  zonedTimeToUtc,
} from "@/lib/gameday";

describe("game day boundaries at 05:00 ET", () => {
  it("04:59 ET belongs to the previous game day, 05:00 to the new one (EST)", () => {
    // EST is UTC-5: 05:00 ET = 10:00 UTC
    expect(gameDayFor(new Date("2026-01-15T09:59:59Z"))).toBe("2026-01-14");
    expect(gameDayFor(new Date("2026-01-15T10:00:00Z"))).toBe("2026-01-15");
  });
  it("works in EDT", () => {
    // EDT is UTC-4: 05:00 ET = 09:00 UTC
    expect(gameDayFor(new Date("2026-07-04T08:59:59Z"))).toBe("2026-07-03");
    expect(gameDayFor(new Date("2026-07-04T09:00:00Z"))).toBe("2026-07-04");
  });
  it("late-night games stay on the same game day", () => {
    // 01:30 ET on 7 Jul is still game day 6 Jul.
    expect(gameDayFor(new Date("2026-07-07T05:30:00Z"))).toBe("2026-07-06");
  });
  it("handles month and year rollovers", () => {
    expect(gameDayFor(new Date("2027-01-01T08:00:00Z"))).toBe("2026-12-31");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });
});

describe("daylight-saving changes", () => {
  it("spring forward (8 Mar 2026): game day start moves from 10:00Z to 09:00Z", () => {
    expect(gameDayStart("2026-03-07").toISOString()).toBe("2026-03-07T10:00:00.000Z");
    expect(gameDayStart("2026-03-08").toISOString()).toBe("2026-03-08T09:00:00.000Z");
    // The game day of 7 Mar is 23 hours long.
    expect(gameDayEnd("2026-03-07").getTime() - gameDayStart("2026-03-07").getTime()).toBe(23 * 3600000);
  });
  it("fall back (1 Nov 2026): game day of 31 Oct is 25 hours long", () => {
    expect(gameDayStart("2026-10-31").toISOString()).toBe("2026-10-31T09:00:00.000Z");
    expect(gameDayStart("2026-11-01").toISOString()).toBe("2026-11-01T10:00:00.000Z");
    expect(gameDayEnd("2026-10-31").getTime() - gameDayStart("2026-10-31").getTime()).toBe(25 * 3600000);
  });
  it("instants inside the DST transition hour map correctly", () => {
    // 01:30 EDT and 01:30 EST on 1 Nov 2026 both belong to game day 31 Oct.
    expect(gameDayFor(new Date("2026-11-01T05:30:00Z"))).toBe("2026-10-31");
    expect(gameDayFor(new Date("2026-11-01T06:30:00Z"))).toBe("2026-10-31");
    // 04:59 EST is still 31 Oct; 05:00 EST is 1 Nov.
    expect(gameDayFor(new Date("2026-11-01T09:59:00Z"))).toBe("2026-10-31");
    expect(gameDayFor(new Date("2026-11-01T10:00:00Z"))).toBe("2026-11-01");
    // Spring forward: 03:30 EDT on 8 Mar is still game day 7 Mar.
    expect(gameDayFor(new Date("2026-03-08T07:30:00Z"))).toBe("2026-03-07");
  });
  it("converts wall-clock ET to UTC either side of a change", () => {
    expect(zonedTimeToUtc(2026, 3, 7, 19, 30).toISOString()).toBe("2026-03-08T00:30:00.000Z");
    expect(zonedTimeToUtc(2026, 3, 8, 19, 30).toISOString()).toBe("2026-03-08T23:30:00.000Z");
  });
});

describe("helpers", () => {
  it("etTimeOnGameDay treats early hours as the next calendar date", () => {
    expect(etTimeOnGameDay("2026-01-15", 19, 30).toISOString()).toBe("2026-01-16T00:30:00.000Z");
    expect(etTimeOnGameDay("2026-01-15", 1, 0).toISOString()).toBe("2026-01-16T06:00:00.000Z");
    expect(etTimeOnGameDay("2026-01-15", 22.5).toISOString()).toBe("2026-01-16T03:30:00.000Z");
  });
  it("computes ISO week keys", () => {
    expect(isoWeekKey("2026-12-15")).toBe("2026-W51");
    expect(isoWeekKey("2027-01-01")).toBe("2026-W53");
    expect(isoWeekKey("2026-01-01")).toBe("2026-W01");
  });
});
