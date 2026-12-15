import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { lockDueCards, voidUnsettledCard } from "@/lib/cards";
import { pickEligibility, sitOut, submitPick } from "@/lib/picks";
import { myCardState, streakView } from "@/lib/views";
import { settleCard } from "@/lib/settlement";
import { recomputeUser } from "@/lib/recompute";
import { rebuildLeaderboards, queryLeaderboard } from "@/lib/leaderboard";
import { AppError } from "@/lib/errors";
import { makeCard, makeUser, resetDb } from "../helpers/db";

const start = (day: string) => new Date(`${day}T23:30:00Z`); // 18:30 ET in winter
const stopId = (card: { stops: { id: string; multiplier: number }[] }, m: number) => card.stops.find((s) => s.multiplier === m)!.id;

beforeEach(resetDb);

describe("pick submission", () => {
  it("accepts a pick before lock and rejects one second after the scheduled start", async () => {
    const user = await makeUser();
    const card = await makeCard("2026-01-10", start("2026-01-10"));
    const before = new Date(card.startsAt.getTime() - 1000);
    await submitPick({ userId: user.id, cardId: card.id, cardStopId: stopId(card, 1), now: before });
    const after = new Date(card.startsAt.getTime() + 1000);
    await expect(submitPick({ userId: user.id, cardId: card.id, cardStopId: stopId(card, 2), now: after })).rejects.toMatchObject({
      code: "card_locked",
    });
    // Exactly at the start is also locked.
    await expect(submitPick({ userId: user.id, cardId: card.id, cardStopId: stopId(card, 2), now: card.startsAt })).rejects.toBeInstanceOf(AppError);
  });

  it("changing a pick keeps one pick and appends revisions", async () => {
    const user = await makeUser();
    const card = await makeCard("2026-01-10", start("2026-01-10"));
    const t = new Date(card.startsAt.getTime() - 3600000);
    await submitPick({ userId: user.id, cardId: card.id, cardStopId: stopId(card, 1), now: t, ip: "1.2.3.4", userAgent: "UA" });
    await submitPick({ userId: user.id, cardId: card.id, cardStopId: stopId(card, 3), now: t });
    const picks = await prisma.pick.findMany({ where: { userId: user.id } });
    expect(picks).toHaveLength(1);
    expect(picks[0].cardStopId).toBe(stopId(card, 3));
    const revs = await prisma.pickRevision.findMany({ where: { userId: user.id } });
    expect(revs).toHaveLength(2);
    expect(revs.find((r) => r.ipHash)?.ipHash).not.toContain("1.2.3.4");
  });

  it("rejects a stop from another card", async () => {
    const user = await makeUser();
    const a = await makeCard("2026-01-10", start("2026-01-10"));
    const b = await makeCard("2026-01-11", start("2026-01-11"));
    await expect(
      submitPick({ userId: user.id, cardId: a.id, cardStopId: stopId(b, 1), now: new Date(a.startsAt.getTime() - 1000) }),
    ).rejects.toMatchObject({ code: "invalid_stop" });
  });

  it("enforces the parking rule on the server", async () => {
    const user = await makeUser();
    const days = ["2026-01-10", "2026-01-11", "2026-01-12"];
    const cards = [];
    for (const d of days) cards.push(await makeCard(d, start(d)));
    for (const c of cards.slice(0, 2)) {
      await submitPick({ userId: user.id, cardId: c.id, cardStopId: stopId(c, 0.5), now: new Date(c.startsAt.getTime() - 1000) });
    }
    // Third consecutive 0.5x is refused even though earlier cards are unsettled.
    await expect(
      submitPick({ userId: user.id, cardId: cards[2].id, cardStopId: stopId(cards[2], 0.5), now: new Date(cards[2].startsAt.getTime() - 1000) }),
    ).rejects.toMatchObject({ code: "safe_stop_disabled" });
    // Voiding an earlier card means that day does not count.
    await voidUnsettledCard(cards[1].id, "test", "system", new Date());
    await submitPick({ userId: user.id, cardId: cards[2].id, cardStopId: stopId(cards[2], 0.5), now: new Date(cards[2].startsAt.getTime() - 1000) });
  });
});

describe("sitting a card out", () => {
  it("records the choice without a pick, and a later pick replaces it", async () => {
    const user = await makeUser();
    const card = await makeCard("2026-01-10", start("2026-01-10"));
    const t = new Date(card.startsAt.getTime() - 3600000);
    await sitOut({ userId: user.id, cardId: card.id, now: t });
    await sitOut({ userId: user.id, cardId: card.id, now: t }); // repeatable
    expect(await prisma.pick.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.abstention.count({ where: { userId: user.id, cardId: card.id } })).toBe(1);
    expect((await myCardState(prisma, user, card)).satOut).toBe(true);

    await submitPick({ userId: user.id, cardId: card.id, cardStopId: stopId(card, 2), now: t });
    expect(await prisma.abstention.count({ where: { userId: user.id } })).toBe(0);
    const state = await myCardState(prisma, user, card);
    expect(state.satOut).toBe(false);
    expect(state.pick?.cardStopId).toBe(stopId(card, 2));
  });

  it("withdraws an existing pick and keeps the revision log", async () => {
    const user = await makeUser();
    const card = await makeCard("2026-01-10", start("2026-01-10"));
    const t = new Date(card.startsAt.getTime() - 3600000);
    await submitPick({ userId: user.id, cardId: card.id, cardStopId: stopId(card, 3), now: t });
    await sitOut({ userId: user.id, cardId: card.id, now: t });
    expect(await prisma.pick.count({ where: { userId: user.id } })).toBe(0);
    const revs = await prisma.pickRevision.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
    expect(revs).toHaveLength(2);
    expect(revs.every((r) => r.cardId === card.id)).toBe(true);
    expect(revs.map((r) => r.cardStopId)).toEqual([stopId(card, 3), null]);
    expect(revs[0].pickId).not.toBeNull(); // the withdrawn pick's revision is untouched
    expect(revs[1].pickId).toBeNull();
  });

  it("is refused once the card has locked", async () => {
    const user = await makeUser();
    const card = await makeCard("2026-01-10", start("2026-01-10"));
    await submitPick({ userId: user.id, cardId: card.id, cardStopId: stopId(card, 1), now: new Date(card.startsAt.getTime() - 1000) });
    await expect(sitOut({ userId: user.id, cardId: card.id, now: card.startsAt })).rejects.toMatchObject({ code: "card_locked" });
    expect(await prisma.pick.count({ where: { userId: user.id } })).toBe(1);
  });

  it("scores nothing and leaves steps, tier and the parking count alone", async () => {
    const user = await makeUser();
    const days = ["2026-01-10", "2026-01-11", "2026-01-12", "2026-01-13"];
    const cards = [];
    for (const d of days) cards.push(await makeCard(d, start(d)));
    const at = (c: { startsAt: Date }) => new Date(c.startsAt.getTime() - 1000);
    // Day 1: a 3x hit is worth two steps. Day 2: 0.5x. Day 3: sat out. Day 4: 0.5x again.
    await submitPick({ userId: user.id, cardId: cards[0].id, cardStopId: stopId(cards[0], 3), now: at(cards[0]) });
    await submitPick({ userId: user.id, cardId: cards[1].id, cardStopId: stopId(cards[1], 0.5), now: at(cards[1]) });
    await sitOut({ userId: user.id, cardId: cards[2].id, now: at(cards[2]) });
    await submitPick({ userId: user.id, cardId: cards[3].id, cardStopId: stopId(cards[3], 0.5), now: at(cards[3]) });
    for (const c of cards) {
      await lockDueCards(new Date(c.startsAt.getTime() + 1000));
      await settleCard(c.id, { kind: "value", value: 38 }, { actorId: "system" });
    }
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(u.streakSteps).toBe(2); // only the 3x hit stepped
    expect(u.totalPoints).toBe(300 + 50 + 50);
    expect(u.consecutiveSafePicks).toBe(2); // the sat-out day did not break or add to the run
    // A fifth card: 0.5x is now unavailable, since sitting out did not reset the count.
    const next = await makeCard("2026-01-14", start("2026-01-14"));
    expect((await pickEligibility(prisma, user.id, next.gameDay)).safeStopDisabled).toBe(true);
  });
});

describe("settlement", () => {
  async function setup() {
    const alice = await makeUser({ displayName: "alice" });
    const bob = await makeUser({ displayName: "bob" });
    const card = await makeCard("2026-01-10", start("2026-01-10"));
    const t = new Date(card.startsAt.getTime() - 1000);
    await submitPick({ userId: alice.id, cardId: card.id, cardStopId: stopId(card, 2), now: t });
    await submitPick({ userId: bob.id, cardId: card.id, cardStopId: stopId(card, 5), now: t });
    await lockDueCards(new Date(card.startsAt.getTime() + 1000));
    return { alice, bob, card };
  }

  it("settles hits and misses, writes stop outcomes and audit", async () => {
    const { alice, bob, card } = await setup();
    const r = await settleCard(card.id, { kind: "value", value: 35 }, { actorId: "system" });
    expect(r.results).toMatchObject({ hit: 1, miss: 1 });
    const a = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    const b = await prisma.user.findUniqueOrThrow({ where: { id: bob.id } });
    expect(a.totalPoints).toBe(200);
    expect(a.streakSteps).toBe(2);
    expect(b.totalPoints).toBe(0);
    const outcomes = await prisma.stopOutcome.findMany({ include: { cardStop: true } });
    expect(outcomes).toHaveLength(6);
    expect(outcomes.filter((o) => o.hit).map((o) => o.cardStop.multiplier).sort()).toEqual([0.5, 1, 2]);
    expect(await prisma.auditLog.count({ where: { action: "card.settle" } })).toBe(1);
  });

  it("replays each card with its original step awards after a correction", async () => {
    const { bob, card } = await setup();
    await prisma.card.update({ where: { id: card.id }, data: { configVersion: "2026.2" } });
    await settleCard(card.id, { kind: "value", value: 28 }, { actorId: "system" });
    const next = await makeCard("2026-01-11", start("2026-01-11"));
    await submitPick({ userId:bob.id, cardId:next.id, cardStopId:stopId(next,5), now:new Date(next.startsAt.getTime()-1000) });
    await lockDueCards(next.startsAt);
    await settleCard(next.id, { kind:"value", value:45 }, { actorId:"system" });
    await settleCard(card.id, { kind:"value", value:45 }, { actorId:"system" });
    expect(await prisma.user.findUniqueOrThrow({ where: { id:bob.id } })).toMatchObject({ streakSteps:4, totalPoints:1000 });
  });

  it("is idempotent", async () => {
    const { alice, card } = await setup();
    await settleCard(card.id, { kind: "value", value: 35 }, { actorId: "system" });
    const snapshot = await prisma.pick.findMany({ orderBy: { id: "asc" } });
    const r2 = await settleCard(card.id, { kind: "value", value: 35 }, { actorId: "system" });
    expect(r2.changed).toBe(false);
    expect(await prisma.pick.findMany({ orderBy: { id: "asc" } })).toEqual(snapshot);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: alice.id } })).totalPoints).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: { startsWith: "card.settle" } } })).toBe(1);
  });

  it("dry run changes nothing", async () => {
    const { card } = await setup();
    const r = await settleCard(card.id, { kind: "value", value: 50 }, { actorId: "system", dryRun: true });
    expect(r.results).toMatchObject({ hit: 2 });
    expect((await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("locked");
  });

  it("re-settlement recomputes later picks", async () => {
    const alice = await makeUser();
    const days = ["2026-01-10", "2026-01-11", "2026-01-12", "2026-01-13"];
    const cards = [];
    for (const d of days) {
      const c = await makeCard(d, start(d));
      cards.push(c);
      await submitPick({ userId: alice.id, cardId: c.id, cardStopId: stopId(c, 1), now: new Date(c.startsAt.getTime() - 1000) });
    }
    await lockDueCards(new Date("2026-02-01T00:00:00Z"));
    // Day 1 miss, days 2-4 hits: tiers 1,1,1 -> 100 each = 300, steps 3.
    await settleCard(cards[0].id, { kind: "value", value: 20 }, { actorId: "system" });
    for (const c of cards.slice(1)) await settleCard(c.id, { kind: "value", value: 30 }, { actorId: "system" });
    let u = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    expect(u.totalPoints).toBe(300);
    expect(u.streakSteps).toBe(3);

    // Stat correction: day 1 was actually a hit. Now 4 hits: tiers 1,1,1,2 -> 500, steps 4.
    await settleCard(cards[0].id, { kind: "value", value: 28 }, { actorId: "admin-1" });
    u = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    expect(u.totalPoints).toBe(500);
    expect(u.streakSteps).toBe(4);
    const last = await prisma.pick.findFirstOrThrow({ where: { cardId: cards[3].id } });
    expect(last).toMatchObject({ tierAtPick: 2, pointsAwarded: 200, streakStepsBefore: 3, streakStepsAfter: 4 });
    expect(await prisma.auditLog.count({ where: { action: "card.resettle", actorId: "admin-1" } })).toBe(1);
  });

  it("voids leave streaks untouched", async () => {
    const { alice, card } = await setup();
    await settleCard(card.id, { kind: "void", reason: "did not play" }, { actorId: "system" });
    const a = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    expect(a.totalPoints).toBe(0);
    expect((await prisma.pick.findFirstOrThrow({ where: { userId: alice.id } })).result).toBe("void");
    expect((await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("void");
  });

  it("recompute reproduces cached points and streaks exactly", async () => {
    const { alice, bob, card } = await setup();
    await settleCard(card.id, { kind: "value", value: 41 }, { actorId: "system" });
    const before = await prisma.user.findMany({ orderBy: { id: "asc" } });
    await prisma.user.updateMany({ data: { totalPoints: 0, streakSteps: 0, bestStreakSteps: 0, currentHitStreak: 0 } });
    for (const u of [alice, bob]) await recomputeUser(prisma, u.id);
    const after = await prisma.user.findMany({ orderBy: { id: "asc" } });
    expect(after.map((u) => [u.totalPoints, u.streakSteps, u.bestStreakSteps, u.currentHitStreak])).toEqual(
      before.map((u) => [u.totalPoints, u.streakSteps, u.bestStreakSteps, u.currentHitStreak]),
    );
  });

  it("leaderboards rebuild from picks", async () => {
    const { alice, bob, card } = await setup();
    await settleCard(card.id, { kind: "value", value: 41 }, { actorId: "system" });
    await rebuildLeaderboards();
    const lb = await queryLeaderboard({ gameDay: "2026-01-10", page: 1, viewerId: alice.id });
    expect(lb.periodKey).toBe("2026-01");
    expect(lb.current).toBe(true);
    expect(lb.rows.map((r) => [r.displayName, r.points])).toEqual([
      ["bob", 500],
      ["alice", 200],
    ]);
    expect(lb.rows[1].rank).toBe(2);
    expect(bob.id).toBe(lb.rows[0].userId);
  });

  it("starts every season (calendar month) from zero", async () => {
    const alice = await makeUser();
    // Three 1x hits at the end of January, then one 1x hit on 1 February.
    const days = ["2026-01-29", "2026-01-30", "2026-01-31", "2026-02-01"];
    const cards = [];
    for (const d of days) {
      const c = await makeCard(d, start(d));
      cards.push(c);
      await submitPick({ userId: alice.id, cardId: c.id, cardStopId: stopId(c, 1), now: new Date(c.startsAt.getTime() - 1000) });
    }
    await lockDueCards(new Date("2026-03-01T00:00:00Z"));
    for (const c of cards.slice(0, 3)) await settleCard(c.id, { kind: "value", value: 30 }, { actorId: "system" });
    let u = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    expect([u.streakSteps, u.totalPoints, u.streakSeason]).toEqual([3, 300, "2026-01"]);

    // Before any February pick settles, February shows a fresh state.
    expect(streakView(u, "2026-02-01")).toMatchObject({ season: "2026-02", streakSteps: 0, tier: 1, totalPoints: 0 });
    expect(streakView(u, "2026-01-31")).toMatchObject({ streakSteps: 3, tier: 2, totalPoints: 300 });

    // The February hit is scored at tier 1, not the tier 2 earned in January.
    await settleCard(cards[3].id, { kind: "value", value: 30 }, { actorId: "system" });
    u = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
    expect([u.streakSteps, u.totalPoints, u.bestStreakSteps, u.streakSeason]).toEqual([1, 100, 1, "2026-02"]);
    expect(await prisma.pick.findFirstOrThrow({ where: { cardId: cards[3].id } })).toMatchObject({ tierAtPick: 1, pointsAwarded: 100 });

    // Each month has its own leaderboard.
    await rebuildLeaderboards();
    const jan = await queryLeaderboard({ gameDay: "2026-02-01", season: "2026-01", page: 1 });
    const feb = await queryLeaderboard({ gameDay: "2026-02-01", page: 1 });
    expect(jan.rows.map((r) => [r.points, r.tier])).toEqual([[300, null]]);
    expect(feb.rows.map((r) => [r.points, r.tier])).toEqual([[100, 1]]);
  });

  it("the parking rule starts over each season", async () => {
    const alice = await makeUser();
    const days = ["2026-01-30", "2026-01-31", "2026-02-01"];
    const cards = [];
    for (const d of days) cards.push(await makeCard(d, start(d)));
    for (const c of cards.slice(0, 2)) {
      await submitPick({ userId: alice.id, cardId: c.id, cardStopId: stopId(c, 0.5), now: new Date(c.startsAt.getTime() - 1000) });
    }
    // Two 0.5x picks in January would block a third in January, but not on 1 February.
    expect((await pickEligibility(prisma, alice.id, "2026-02-01")).safeStopDisabled).toBe(false);
    await expect(
      submitPick({ userId: alice.id, cardId: cards[2].id, cardStopId: stopId(cards[2], 0.5), now: new Date(cards[2].startsAt.getTime() - 1000) }),
    ).resolves.toBeTruthy();
  });
});
