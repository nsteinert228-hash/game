import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { pipelineConfig } from "@/config/pipeline";
import { prisma } from "@/lib/db";
import { generateCard, rankPlayers } from "@/lib/pipeline/generate";
import { etTimeOnGameDay } from "@/lib/gameday";
import { makeCard, resetDb } from "../helpers/db";
import { TestClock, makeProviders, nbaGame, nhlGame, star } from "../helpers/pipeline";

const DAY = "2026-11-10";
const at = (h: number, m = 0) => etTimeOnGameDay(DAY, h, m);

beforeEach(resetDb);

describe("choosing the game", () => {
  it("prefers primetime games and records scores in the trace", async () => {
    const clock = new TestClock(at(9));
    const early = nbaGame(DAY, 13, "Early Hawks", "Day Bulls");
    const prime = nbaGame(DAY, 19.5, "Prime Kings", "Night Suns");
    const { providers } = makeProviders([early, prime], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.status).toBe("published");
    expect(r.card!.externalGameId).toBe(prime.id);
    expect(r.trace.tier).toBe("primetime");
    expect(r.trace.candidates[0].score.total).toBeGreaterThan(0);
    const stored = await prisma.card.findUniqueOrThrow({ where: { id: r.card!.id } });
    expect((stored.selectionTrace as { candidates: unknown[] }).candidates).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { actorId: "system", action: "card.publish" } })).toBe(1);
  });

  it("widens to any start time when there is no primetime game", async () => {
    const clock = new TestClock(at(8));
    const early = nbaGame(DAY, 14, "Early Hawks", "Day Bulls");
    const { providers } = makeProviders([early], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.trace.tier).toBe("any_time");
    expect(r.status).toBe("published");
  });

  it("only considers the leagues enabled in config (NFL and NBA by default)", async () => {
    const clock = new TestClock(at(9));
    const { providers } = makeProviders([nhlGame(DAY, 19, "Ice Wolves", "Frost Bears"), nbaGame(DAY, 13, "Early Hawks", "Day Bulls")], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.sport).toBe("nba");
    expect(r.trace.candidates.every((c) => c.sport === "nba")).toBe(true);
  });

  it("applies the standalone and rotation scores", async () => {
    // Rotation needs a second league: enable NHL for this test only.
    const enabled = [...pipelineConfig.US_SPORTS];
    pipelineConfig.US_SPORTS.splice(0, enabled.length, "nfl", "nba", "nhl");
    onTestFinished(() => void pipelineConfig.US_SPORTS.splice(0, pipelineConfig.US_SPORTS.length, ...enabled));
    // Three NBA games overlap; one NHL game stands alone. Previous 3 cards were NBA.
    for (const [i, d] of ["2026-11-07", "2026-11-08", "2026-11-09"].entries()) {
      const c = await makeCard(d, etTimeOnGameDay(d, 19), { sport: "nba", homeTeam: `X${i}`, awayTeam: `Y${i}` });
      await prisma.card.update({ where: { id: c.id }, data: { status: "settled" } });
    }
    const clock = new TestClock(at(9));
    const games = [
      nbaGame(DAY, 19, "A1", "B1"),
      nbaGame(DAY, 19, "A2", "B2"),
      nbaGame(DAY, 19.5, "A3", "B3"),
      nhlGame(DAY, 19, "Ice Wolves", "Frost Bears"),
    ];
    const { providers } = makeProviders(games, clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.sport).toBe("nhl");
    const nba = r.trace.candidates.find((c) => c.sport === "nba");
    expect(nba?.score.sportRotation ?? 3).toBe(3);
  });

  it("penalises teams used in the last 7 cards", async () => {
    const c = await makeCard("2026-11-09", etTimeOnGameDay("2026-11-09", 19), { homeTeam: "Prime Kings", awayTeam: "Z" });
    await prisma.card.update({ where: { id: c.id }, data: { status: "settled" } });
    const clock = new TestClock(at(9));
    const a = nbaGame(DAY, 19.5, "Prime Kings", "Night Suns");
    const b = nbaGame(DAY, 19.5, "Fresh Owls", "New Rams");
    const { providers } = makeProviders([a, b], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.externalGameId).toBe(b.id);
  });

  it("gives a playoff bonus", async () => {
    const clock = new TestClock(at(9));
    const a = nbaGame(DAY, 19, "Reg Season", "Team");
    const b = nbaGame(DAY, 19, "Playoff", "Team", undefined, { isPlayoff: true });
    const { providers } = makeProviders([a, b], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.externalGameId).toBe(b.id);
  });
});

describe("choosing the player and stat", () => {
  it("takes the highest headline line among eligible players", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h, a) => [
      star("nba:big", "Big Scorer", h, 31, { injury: "questionable" }),
      star("nba:mid", "Mid Scorer", a, 25),
      star("nba:low", "Low Scorer", h, 18),
    ]);
    const { providers } = makeProviders([g], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.playerName).toBe("Mid Scorer");
  });

  it("skips players featured in the previous 14 cards", async () => {
    const c = await makeCard("2026-11-01", etTimeOnGameDay("2026-11-01", 19), { externalPlayerId: "nba:big" });
    await prisma.card.update({ where: { id: c.id }, data: { status: "settled" } });
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h, a) => [star("nba:big", "Big Scorer", h, 31), star("nba:mid", "Mid Scorer", a, 25)]);
    const { providers } = makeProviders([g], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.playerName).toBe("Mid Scorer");
  });

  it("prefers the stat with the most distinct stops", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h) => [
      {
        id: "nba:x",
        name: "Stat Guy",
        teamId: h,
        props: [
          { stat: "points", mean: 0.9, alternates: false, final: 2 },
          { stat: "assists", mean: 8.6, alternates: true, final: 9 },
        ],
      },
    ]);
    const { providers } = makeProviders([g], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.statType).toBe("assists");
  });

  it("NFL falls back to the top non-QB yardage line when no QB is eligible", () => {
    const players = [
      { playerId: "rb", name: "RB", teamId: "t", props: [{ stat: "rushing_yards" as const, mainLine: 74.5 }] },
      { playerId: "wr", name: "WR", teamId: "t", props: [{ stat: "receiving_yards" as const, mainLine: 88.5 }] },
    ];
    expect(rankPlayers("nfl", players).map((p) => p.playerId)).toEqual(["wr", "rb"]);
    const withQb = [...players, { playerId: "qb", name: "QB", teamId: "t", props: [{ stat: "passing_yards" as const, mainLine: 240.5 }] }];
    expect(rankPlayers("nfl", withQb)[0].playerId).toBe("qb");
  });
});

describe("validation falls through to the next candidate", () => {
  it("stale odds -> next player", async () => {
    const clock = new TestClock(at(9));
    const stale = new Date(at(9).getTime() - 45 * 60000).toISOString();
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h, a) => [
      { id: "nba:s", name: "Stale Star", teamId: h, props: [{ stat: "points", mean: 30, alternates: true, updatedAt: stale }] },
      star("nba:f", "Fresh Guard", a, 21),
    ]);
    const { providers } = makeProviders([g], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.playerName).toBe("Fresh Guard");
    const attempt = r.trace.candidates[0].attempts.find((x) => x.playerId === "nba:s");
    expect(attempt!.failedChecks.join()).toContain("older than 30 minutes");
  });

  it("1x probability outside 42-58% -> next player", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h, a) => [
      { id: "nba:s", name: "Skewed", teamId: h, props: [{ stat: "points", mean: 30, alternates: true, mainOverProbability: 0.65 }] },
      star("nba:f", "Fine", a, 21),
    ]);
    const { providers } = makeProviders([g], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.playerName).toBe("Fine");
    expect(r.trace.candidates[0].attempts[0].failedChecks.join()).toMatch(/outside 42-58%/);
  });

  it("fewer than 3 stops -> next game", async () => {
    const clock = new TestClock(at(9));
    const bad = nbaGame(DAY, 19.5, "Kings", "Suns", (h) => [
      { id: "nba:t", name: "Tiny", teamId: h, props: [{ stat: "threes_made", mean: 0.6, alternates: false }] },
    ], { isPlayoff: true });
    const good = nbaGame(DAY, 20, "Owls", "Rams");
    const { providers } = makeProviders([bad, good], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.externalGameId).toBe(good.id);
    expect(r.trace.candidates[0].rejected).toBe("no player passed validation");
  });

  it("game within 3 hours -> next game", async () => {
    const clock = new TestClock(at(16, 30));
    const soon = nbaGame(DAY, 18, "Soon", "Team", undefined, { isPlayoff: true });
    const later = nbaGame(DAY, 22, "Later", "Team");
    const { providers } = makeProviders([soon, later], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.externalGameId).toBe(later.id);
    expect(r.trace.candidates[0].rejected).toMatch(/under 3 hours/);
  });

  it("player missing from the stats roster -> next player", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns");
    const { providers, store } = makeProviders([g], clock);
    store.set("getRoster", [g.id], [{ id: g.players[1].id, name: g.players[1].name, teamId: g.players[1].teamId }]);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.card!.externalPlayerId).toBe(g.players[1].id);
    expect(r.trace.candidates[0].attempts[0].failedChecks).toContain("player id not found in stats data");
  });
});

describe("no-card days", () => {
  it("no games: no card and admins alerted", async () => {
    const clock = new TestClock(at(9));
    const { providers } = makeProviders([], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.status).toBe("no_candidates");
    expect(await prisma.alert.count({ where: { kind: "no_card" } })).toBe(1);
    expect(await prisma.card.count()).toBe(0);
  });

  it("nothing valid: keeps retrying until the cutoff, then gives up", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h) => [
      { id: "nba:t", name: "Tiny", teamId: h, props: [{ stat: "threes_made", mean: 0.6 }] },
    ]);
    const { providers } = makeProviders([g], clock);
    expect((await generateCard({ now: clock.now(), providers })).status).toBe("not_found_yet");
    clock.set(at(16, 31));
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.status).toBe("no_card");
    expect(await prisma.alert.count({ where: { kind: "no_card" } })).toBe(1);
  });

  it("does nothing before 06:00 ET", async () => {
    const clock = new TestClock(at(5, 30));
    const { providers } = makeProviders([nbaGame(DAY, 19.5, "Kings", "Suns")], clock);
    expect((await generateCard({ now: clock.now(), providers })).status).toBe("too_early");
  });
});

describe("pinned cards", () => {
  it("uses the pinned game, player and stat", async () => {
    const clock = new TestClock(at(9));
    const a = nbaGame(DAY, 19.5, "Kings", "Suns", undefined, { isPlayoff: true });
    const b = nbaGame(DAY, 20, "Owls", "Rams");
    await prisma.cardPin.create({
      data: { gameDay: DAY, sport: "nba", externalGameId: b.id, externalPlayerId: b.players[1].id, statType: "rebounds", createdBy: "admin" },
    });
    const { providers } = makeProviders([a, b], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.status).toBe("published");
    expect(r.card).toMatchObject({ externalGameId: b.id, externalPlayerId: b.players[1].id, statType: "rebounds" });
    expect(r.card!.stops.find((s) => s.multiplier === 2)!.source).toBe("modelled");
  });

  it("alerts when the pin fails validation and does not publish", async () => {
    const clock = new TestClock(at(9));
    const b = nbaGame(DAY, 20, "Owls", "Rams", (h) => [
      { id: "nba:t", name: "Tiny", teamId: h, props: [{ stat: "threes_made", mean: 0.6 }] },
    ]);
    await prisma.cardPin.create({
      data: { gameDay: DAY, sport: "nba", externalGameId: b.id, externalPlayerId: "nba:t", statType: "threes_made", createdBy: "admin" },
    });
    const { providers } = makeProviders([b], clock);
    const r = await generateCard({ now: clock.now(), providers });
    expect(r.status).toBe("pin_failed");
    expect(await prisma.alert.count({ where: { kind: "pin_invalid" } })).toBe(1);
  });
});

describe("line-depth logging", () => {
  it("stores the feed line count, odds snapshot and stop sources", async () => {
    const clock = new TestClock(at(9));
    const { providers } = makeProviders([nbaGame(DAY, 19.5, "Kings", "Suns")], clock);
    const r = await generateCard({ now: clock.now(), providers });
    const card = await prisma.card.findUniqueOrThrow({ where: { id: r.card!.id }, include: { stops: true } });
    expect(card.feedLineCount).toBeGreaterThan(5);
    expect((card.oddsSnapshot as { lines: unknown[] }).lines.length).toBe(card.feedLineCount);
    expect(card.stops.every((s) => s.source === "feed" || s.source === "modelled")).toBe(true);
    expect(card.contextLine).toMatch(/^Averaging \d+\.\d points over his last 10 games$/);
  });
});
