/**
 * Pick submission (spec 8): enforced in one database transaction.
 */
import crypto from "node:crypto";
import { gameConfig } from "@/config/game";
import { prisma, type Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { seasonStartDay } from "@/lib/gameday";
import { consecutiveSafeFromHistory, isSafeMultiplier, isSafeStopAllowed } from "@/lib/scoring";
import type { Pick as PickRow } from "@prisma/client";

export interface SubmitPickInput {
  userId: string;
  cardId: string;
  cardStopId: string;
  ip?: string | null;
  userAgent?: string | null;
  now?: Date;
}

export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const salt = process.env.IP_HASH_SALT ?? "daily-pick";
  return crypto.createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

/**
 * Parking-rule counter at the time of a card, derived from the user's earlier
 * non-void picks (settled or not), so an unsettled previous card still counts.
 */
export async function consecutiveSafeBefore(db: Db, userId: string, gameDay: string): Promise<number> {
  // Each season starts the parking-rule count over.
  const from = gameConfig.STREAK_RESETS_EACH_SEASON ? seasonStartDay(gameDay) : "0000-00-00";
  const earlier = await db.pick.findMany({
    where: { userId, result: { not: "void" }, card: { gameDay: { lt: gameDay, gte: from }, status: { not: "void" } } },
    select: { card: { select: { gameDay: true } }, cardStop: { select: { multiplier: true } } },
  });
  earlier.sort((a, b) => a.card.gameDay.localeCompare(b.card.gameDay));
  return consecutiveSafeFromHistory(earlier.map((p) => p.cardStop.multiplier));
}

export interface PickEligibility {
  safeStopDisabled: boolean;
  consecutiveSafePicks: number;
  reason: string | null;
}

export async function pickEligibility(db: Db, userId: string, gameDay: string): Promise<PickEligibility> {
  const n = await consecutiveSafeBefore(db, userId, gameDay);
  const allowed = isSafeStopAllowed(n);
  const safe = gameConfig.STOPS.find((s) => s.isSafe);
  return {
    safeStopDisabled: !allowed,
    consecutiveSafePicks: n,
    reason: allowed
      ? null
      : `You've taken the ${safe?.multiplier}x stop on your last ${n} cards. Pick a bigger line today to keep playing it safe later.`,
  };
}

export function isAdult(dateOfBirth: Date, now: Date, minAge = 18): boolean {
  const y = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const m = now.getUTCMonth() - dateOfBirth.getUTCMonth();
  const d = now.getUTCDate() - dateOfBirth.getUTCDate();
  const age = m < 0 || (m === 0 && d < 0) ? y - 1 : y;
  return age >= minAge;
}

export async function submitPick(input: SubmitPickInput): Promise<PickRow> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: input.userId } });
    if (!user || user.deletedAt) throw new AppError("unauthorized", "Sign in to pick");
    if (!user.displayName || !user.dateOfBirth || !user.ageConfirmedAt || !user.region)
      throw new AppError("profile_incomplete", "Finish setting up your profile first");

    // Lock the card row so a lock/void cannot interleave with this submission.
    const rows = await tx.$queryRaw<{ id: string; status: string; startsAt: Date; gameDay: string }[]>`
      SELECT id, status::text AS status, "startsAt", "gameDay" FROM "Card" WHERE id = ${input.cardId}::uuid FOR UPDATE`;
    const card = rows[0];
    if (!card) throw new AppError("not_found", "Card not found");
    // 1. Open and before the scheduled start on the server clock.
    if (now.getTime() >= new Date(card.startsAt).getTime()) throw new AppError("card_locked", "This card is locked");
    if (card.status !== "open") throw new AppError("card_not_open", `This card is ${card.status}`);

    // 2. The stop belongs to the card.
    const stop = await tx.cardStop.findFirst({ where: { id: input.cardStopId, cardId: card.id } });
    if (!stop) throw new AppError("invalid_stop", "That stop is not on this card");

    // 3. Parking rule.
    if (isSafeMultiplier(stop.multiplier)) {
      const n = await consecutiveSafeBefore(tx, input.userId, card.gameDay);
      if (!isSafeStopAllowed(n)) throw new AppError("safe_stop_disabled", `The ${stop.multiplier}x stop is not available to you on this card`);
    }

    // 4. Upsert the pick and append a revision.
    const pick = await tx.pick.upsert({
      where: { userId_cardId: { userId: input.userId, cardId: card.id } },
      create: { userId: input.userId, cardId: card.id, cardStopId: stop.id, submittedAt: now },
      update: { cardStopId: stop.id, submittedAt: now },
    });
    await tx.pickRevision.create({
      data: {
        pickId: pick.id,
        userId: input.userId,
        cardId: card.id,
        cardStopId: stop.id,
        submittedAt: now,
        ipHash: hashIp(input.ip),
        userAgent: input.userAgent?.slice(0, 500) ?? null,
      },
    });
    return pick;
  });
}

/** Share of picks on each stop. Only call for cards that are no longer open. */
export async function pickDistribution(db: Db, cardId: string): Promise<{ cardStopId: string; count: number; share: number }[]> {
  const groups = await db.pick.groupBy({ by: ["cardStopId"], where: { cardId }, _count: { _all: true } });
  const total = groups.reduce((a, g) => a + g._count._all, 0);
  return groups.map((g) => ({ cardStopId: g.cardStopId, count: g._count._all, share: total ? g._count._all / total : 0 }));
}
