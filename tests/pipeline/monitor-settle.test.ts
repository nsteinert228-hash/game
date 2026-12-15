import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { generateCard } from "@/lib/pipeline/generate";
import { monitorOpenCards } from "@/lib/pipeline/monitor";
import { settleLockedCards } from "@/lib/pipeline/settle";
import { runGenerateCard, runLockCards, runMonitorCard, runSettleCards } from "@/lib/pipeline";
import { lockDueCards } from "@/lib/cards";
import { submitPick } from "@/lib/picks";
import { outbox } from "@/lib/email";
import { etTimeOnGameDay } from "@/lib/gameday";
import { makeUser, resetDb } from "../helpers/db";
import { TestClock, makeProviders, nbaGame, star } from "../helpers/pipeline";
import type { SyntheticGame } from "@/lib/providers/fixture-builder";

const DAY = "2026-11-10";
const at = (h: number, m = 0) => etTimeOnGameDay(DAY, h, m);

beforeEach(async () => {
  await resetDb();
  outbox.length = 0;
});

async function publishedWith(games: SyntheticGame[], clock: TestClock) {
  const ctx = makeProviders(games, clock);
  const r = await generateCard({ now: clock.now(), providers: ctx.providers });
  expect(r.status).toBe("published");
  return { ...ctx, card: r.card! };
}

describe("monitor-card", () => {
  it("replaces the card when the player is ruled out 4 hours before lock, and notifies pickers", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h, a) => [
      star("nba:star", "Kings Star", h, 30, { injuryTimeline: [{ at: at(15, 15).toISOString(), status: "out" }] }),
      star("nba:two", "Suns Guard", a, 24),
    ]);
    const { providers, card } = await publishedWith([g], clock);
    expect(card.playerName).toBe("Kings Star");
    const user = await makeUser();
    await submitPick({ userId: user.id, cardId: card.id, cardStopId: card.stops[1].id, now: clock.now() });

    clock.set(at(15, 30)); // 4 hours before the 19:30 lock
    const actions = await monitorOpenCards(clock.now(), providers);
    expect(actions[0].action).toBe("replaced");
    const old = await prisma.card.findUniqueOrThrow({ where: { id: card.id } });
    expect(old.status).toBe("void");
    const replacement = await prisma.card.findFirstOrThrow({ where: { gameDay: DAY, status: "open" } });
    expect(replacement.playerName).toBe("Suns Guard");
    expect(replacement.replacesCardId).toBe(card.id);
    expect((await prisma.pick.findFirstOrThrow({ where: { userId: user.id } })).result).toBe("void");
    expect(outbox.some((m) => m.to === user.email && /replaced/i.test(m.subject))).toBe(true);
    expect(await prisma.alert.count({ where: { kind: "card_replaced" } })).toBe(1);
  });

  it("voids (no replacement) when ruled out within 90 minutes of lock", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h, a) => [
      star("nba:star", "Kings Star", h, 30, { injuryTimeline: [{ at: at(18, 30).toISOString(), status: "out" }] }),
      star("nba:two", "Suns Guard", a, 24),
    ]);
    const { providers, card } = await publishedWith([g], clock);
    const user = await makeUser({});
    await prisma.user.update({ where: { id: user.id }, data: { streakSteps: 4 } });
    await submitPick({ userId: user.id, cardId: card.id, cardStopId: card.stops[1].id, now: clock.now() });
    clock.set(at(18, 45));
    const actions = await monitorOpenCards(clock.now(), providers);
    expect(actions[0].action).toBe("voided");
    expect(await prisma.card.count({ where: { gameDay: DAY, status: "open" } })).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).streakSteps).toBe(4);
  });

  it("allows only one replacement per day", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h, a) => [
      star("nba:a", "A", h, 30, { injuryTimeline: [{ at: at(10).toISOString(), status: "out" }] }),
      star("nba:b", "B", a, 26, { injuryTimeline: [{ at: at(11).toISOString(), status: "out" }] }),
      star("nba:c", "C", a, 20),
    ]);
    const { providers } = await publishedWith([g], clock);
    clock.set(at(10, 5));
    expect((await monitorOpenCards(clock.now(), providers))[0].action).toBe("replaced");
    clock.set(at(11, 5));
    expect((await monitorOpenCards(clock.now(), providers))[0].action).toBe("voided");
  });

  it("follows start-time changes and voids on postponement", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", undefined, {
      statusTimeline: [
        { at: at(10).toISOString(), status: "scheduled", startsAt: at(20).toISOString() },
        { at: at(19).toISOString(), status: "postponed" },
      ],
    });
    const { providers, card } = await publishedWith([g], clock);
    clock.set(at(10, 10));
    expect((await monitorOpenCards(clock.now(), providers))[0].action).toBe("start_time_updated");
    expect((await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).startsAt.toISOString()).toBe(at(20).toISOString());
    clock.set(at(19, 5)); // 55 min before the new lock: void only
    expect((await monitorOpenCards(clock.now(), providers))[0].action).toBe("voided");
  });

  it("lines are never updated after publish", async () => {
    const clock = new TestClock(at(9));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns");
    const { providers, card, store } = await publishedWith([g], clock);
    store.set("getPlayerPropLines", [g.id, card.externalPlayerId, "points"], [{ line: 40.5, overPrice: -110, underPrice: -110 }]);
    clock.set(at(12));
    await monitorOpenCards(clock.now(), providers);
    const after = await prisma.cardStop.findMany({ where: { cardId: card.id }, orderBy: { multiplier: "asc" } });
    expect(after.map((s) => s.line)).toEqual(card.stops.map((s) => s.line));
  });
});

describe("settle-cards", () => {
  async function lockedCard(g: SyntheticGame) {
    const clock = new TestClock(at(9));
    const ctx = await publishedWith([g], clock);
    const user = await makeUser();
    await submitPick({ userId: user.id, cardId: ctx.card.id, cardStopId: ctx.card.stops.find((s) => s.multiplier === 1)!.id, now: clock.now() });
    clock.set(at(19, 31));
    await lockDueCards(clock.now());
    return { ...ctx, clock, user };
  }

  it("requires final + delay + two agreeing fetches 10 minutes apart", async () => {
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h) => [star("nba:s", "Star", h, 27.2, { props: [{ stat: "points", mean: 27.2, alternates: true, final: 33 }] })]);
    const { providers, clock, card, user } = await lockedCard(g);
    const final = Date.parse(g.startsAt) + 150 * 60000;
    clock.set(new Date(final - 60000));
    expect((await settleLockedCards(clock.now(), providers))[0].detail).toBe("game in_progress");
    clock.set(new Date(final + 60000));
    expect((await settleLockedCards(clock.now(), providers))[0].detail).toBe("final first seen");
    clock.advance(30);
    expect((await settleLockedCards(clock.now(), providers))[0].detail).toBe("settle delay");
    clock.advance(31);
    expect((await settleLockedCards(clock.now(), providers))[0].detail).toBe("first stat fetch");
    clock.advance(5);
    expect((await settleLockedCards(clock.now(), providers))[0].detail).toBe("awaiting confirmation fetch");
    clock.advance(5);
    const r = await settleLockedCards(clock.now(), providers);
    expect(r[0]).toMatchObject({ action: "settled", detail: "33" });
    const settled = await prisma.card.findUniqueOrThrow({ where: { id: card.id } });
    expect(settled).toMatchObject({ status: "settled", finalStatValue: 33 });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).totalPoints).toBe(100);
    // Idempotent: nothing more to do.
    expect(await settleLockedCards(clock.now(), providers)).toEqual([]);
  });

  it("restarts the confirmation when the value changes between fetches", async () => {
    const g = nbaGame(DAY, 19.5, "Kings", "Suns");
    const final = new Date(Date.parse(g.startsAt) + 150 * 60000);
    g.players[0].props[0].corrections = [{ at: new Date(final.getTime() + 66 * 60000).toISOString(), value: 12 }];
    const { providers, clock, card } = await lockedCard(g);
    clock.set(new Date(final.getTime() + 60000));
    await settleLockedCards(clock.now(), providers); // final seen
    clock.advance(61);
    await settleLockedCards(clock.now(), providers); // first fetch (original value)
    clock.advance(10);
    expect((await settleLockedCards(clock.now(), providers))[0].detail).toMatch(/value changed .* -> 12/);
    clock.advance(10);
    expect((await settleLockedCards(clock.now(), providers))[0].action).toBe("settled");
    expect((await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).finalStatValue).toBe(12);
  });

  it("voids when the player did not play", async () => {
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h) => [star("nba:s", "Star", h, 27, { participated: false })]);
    const { providers, clock, card } = await lockedCard(g);
    clock.set(new Date(Date.parse(g.startsAt) + 151 * 60000));
    await settleLockedCards(clock.now(), providers);
    clock.advance(61);
    expect((await settleLockedCards(clock.now(), providers))[0]).toMatchObject({ action: "voided", detail: "player did not play" });
    expect((await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("void");
  });

  it("waits on implausible values and holds + alerts after the deadline", async () => {
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", (h) => [star("nba:s", "Star", h, 27, { props: [{ stat: "points", mean: 27, alternates: true, final: 250 }] })]);
    const { providers, clock, card } = await lockedCard(g);
    clock.set(new Date(Date.parse(g.startsAt) + 151 * 60000));
    await settleLockedCards(clock.now(), providers);
    clock.advance(61);
    expect((await settleLockedCards(clock.now(), providers))[0].detail).toBe("implausible value 250");
    clock.set(new Date(Date.parse(g.startsAt) + (150 + 6 * 60 + 1) * 60000));
    expect((await settleLockedCards(clock.now(), providers))[0].action).toBe("held");
    expect((await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).heldAt).not.toBeNull();
    expect(await prisma.alert.count({ where: { kind: "settlement_held" } })).toBe(1);
    await settleLockedCards(clock.now(), providers);
    expect(await prisma.alert.count({ where: { kind: "settlement_held" } })).toBe(1);
  });

  it("voids a suspended game not completed within the game day", async () => {
    const g = nbaGame(DAY, 19.5, "Kings", "Suns", undefined, { statusTimeline: [{ at: at(20).toISOString(), status: "suspended" }] });
    const { providers, clock, card } = await lockedCard(g);
    clock.set(at(23));
    expect((await settleLockedCards(clock.now(), providers))[0].action).toBe("waiting");
    clock.set(etTimeOnGameDay(DAY, 29, 1)); // 05:01 next day
    expect((await settleLockedCards(clock.now(), providers))[0]).toMatchObject({ action: "voided" });
    expect((await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).voidReason).toBe("game suspended");
  });
});

describe("job runner", () => {
  it("records JobRuns and respects the pause flag", async () => {
    const clock = new TestClock(at(9));
    const { providers } = makeProviders([nbaGame(DAY, 19.5, "Kings", "Suns")], clock);
    await prisma.automationPause.create({ data: { scope: DAY, createdBy: "admin" } });
    const paused = await runGenerateCard({ now: clock.now(), providers });
    expect(paused.outcome).toBe("skipped");
    expect(await prisma.card.count()).toBe(0);
    await prisma.automationPause.deleteMany();
    await prisma.automationPause.create({ data: { scope: "global", createdBy: "admin" } });
    expect((await runLockCards({ now: clock.now(), providers })).outcome).toBe("skipped");
    await prisma.automationPause.deleteMany();
    const ok = await runGenerateCard({ now: clock.now(), providers });
    expect(ok.outcome).toBe("success");
    expect(await prisma.card.count({ where: { status: "open" } })).toBe(1);
    expect(await prisma.jobRun.count({ where: { job: "generate-card" } })).toBe(2);
  });

  it("alerts after two consecutive failures and when a provider is down", async () => {
    const clock = new TestClock(at(9));
    let down = false;
    const { providers } = makeProviders([nbaGame(DAY, 19.5, "Kings", "Suns")], clock, { failing: () => down });
    await runGenerateCard({ now: clock.now(), providers });
    down = true;
    expect((await runMonitorCard({ now: clock.now(), providers })).outcome).toBe("failed");
    clock.advance(10);
    expect((await runMonitorCard({ now: clock.now(), providers })).outcome).toBe("failed");
    expect(await prisma.alert.count({ where: { kind: "job_failing" } })).toBe(1);
  });

  it("runs the full day end to end without admin action", async () => {
    const clock = new TestClock(at(6));
    const g = nbaGame(DAY, 19.5, "Kings", "Suns");
    const { providers } = makeProviders([g], clock);
    const user = await makeUser();
    let picked = false;
    // Tick every 10 minutes from 06:00 until 05:00 the next morning.
    while (clock.now() < etTimeOnGameDay(DAY, 29)) {
      const ctx = { now: clock.now(), providers };
      await runLockCards(ctx);
      await runGenerateCard(ctx);
      await runMonitorCard(ctx);
      await runSettleCards(ctx);
      if (!picked) {
        const card = await prisma.card.findFirst({ where: { status: "open" }, include: { stops: true } });
        if (card) {
          await submitPick({ userId: user.id, cardId: card.id, cardStopId: card.stops.find((s) => s.multiplier === 1)!.id, now: clock.now() });
          picked = true;
        }
      }
      clock.advance(10);
    }
    const card = await prisma.card.findFirstOrThrow({ where: { gameDay: DAY } });
    expect(card.status).toBe("settled");
    // week, season (calendar month) and all time
    expect(await prisma.leaderboardEntry.count({ where: { userId: user.id } })).toBe(3);
  });
});
