import { describe, expect, it } from "vitest";
import { createBalldontlieProviders } from "@/lib/providers/balldontlie";
import { liveReading, regulationPace } from "@/lib/card-context";

const row = { game: { date: "2026-11-01", status: "Final", home_team_id: 3 }, team: { id: 3 }, min: "30:30", pts: 21, ast: 5, reb: 4, fga: 16, fg3a: 8, fg3m: 3 };
function provider(data: unknown[], status = "in_progress") {
  return createBalldontlieProviders({ apiKey: "fixture", fetchImpl: async url =>
    Response.json({ data: String(url).includes("/games/") ?
      { id: 7, datetime: "2026-11-02T01:00:00Z", period: 3, time: "3:15", status_state: status } : data }) }).stats;
}

describe("NBA card context", () => {
  it("uses completed appearances only, deduplicates, and preserves real zeros", async () => {
    const stats = provider([row, row, {...row, min: "00:00"}, {...row, game: { ...row.game, date:"2026-11-02" }},
      {...row, game: {date:"2026-10-29", status:"Q3"}}, {...row, pts:0, game:{date:"2026-10-31",status:"Final"}}]);
    const games = await stats.getGameLog("nba:1","points","2026-11-02");
    expect(games.map(g => g.value)).toEqual([0,21]);
    expect(games[1]).toMatchObject({ minutes:30.5, attempts:16, home:true });
    expect((await stats.getGameLog("nba:1","threes_made","2026-11-02"))[1]).toMatchObject({ attempts:8, value:3 });
  });
  it("reports a provisional total and clock only during or after play", async () => {
    const read = (state: string) => liveReading(provider([row],state),"nba:7","nba:1","pra");
    expect(await read("scheduled")).toBeNull();
    expect(await read("in_progress")).toMatchObject({value:30, period:3, clock:"3:15", final:false});
    expect(await read("final")).toMatchObject({value:30, final:true});
  });
  it("does not extrapolate early returns, overtime, or stale finals", () => {
    const half = { period:2, clock:"0:00", value:18, checkedAt:"", final:false };
    expect(regulationPace(half)).toBe(36);
    for (const change of [{period:1,clock:"11:30"}, {period:5}, {final:true}, {clock:""}]) {
      expect(regulationPace({...half,...change})).toBeNull();
    }
  });
  it("never mistakes missing inputs for zeros or confirmed absence", async () => {
    const incomplete = provider([{...row, ast:null}]);
    expect(await incomplete.getGameLog("nba:1","pra","2026-11-02")).toEqual([]);
    expect(await liveReading(incomplete,"nba:7","nba:1","pra")).toBeNull();
    await expect(provider([]).getPlayerStat("nba:7","nba:1","points")).rejects.toThrow("unconfirmed");
  });
});
