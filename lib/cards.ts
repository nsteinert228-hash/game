/**
 * Card lifecycle: create, publish, lock, void, edit (spec 2.1, 3A.6).
 * Settlement lives in lib/settlement.ts.
 */
import { gameConfig } from "@/config/game";
import { prisma, Prisma, type Db } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import type { StopSource } from "@/lib/lines";
import type { Sport } from "@/lib/providers/types";
import type { Card, CardStop, CardStatus } from "@prisma/client";

export type CardWithStops = Card & { stops: CardStop[] };

export interface StopInput {
  multiplier: number;
  line: number;
  fairProbability?: number | null;
  targetProbability?: number | null;
  source: StopSource;
}

export interface CardInput {
  gameDay: string;
  sport: Sport;
  league?: string | null;
  externalGameId?: string | null;
  homeTeam: string;
  awayTeam: string;
  startsAt: Date;
  playerName: string;
  externalPlayerId?: string | null;
  playerTeam: string;
  statType: string;
  contextLine?: string | null;
  stops: StopInput[];
  oddsSnapshot?: unknown;
  selectionTrace?: unknown;
  feedLineCount?: number | null;
  createdBy: string;
  replacesCardId?: string | null;
}

const json = (v: unknown) =>
  v === undefined || v === null ? Prisma.JsonNull : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue);

/** Structural checks every published card must pass, automated or manual. */
export function stopStructureProblems(stops: Pick<StopInput, "multiplier" | "line" | "fairProbability">[]): string[] {
  const problems: string[] = [];
  const valid = new Set(gameConfig.STOPS.map((s) => s.multiplier));
  const sorted = [...stops].sort((a, b) => a.multiplier - b.multiplier);
  if (sorted.length < gameConfig.MIN_STOPS) problems.push(`needs at least ${gameConfig.MIN_STOPS} stops`);
  if (sorted.length > gameConfig.STOPS.length) problems.push(`at most ${gameConfig.STOPS.length} stops`);
  if (!sorted.some((s) => s.multiplier === gameConfig.MAIN_MULTIPLIER)) problems.push(`must include ${gameConfig.MAIN_MULTIPLIER}x`);
  if (new Set(sorted.map((s) => s.multiplier)).size !== sorted.length) problems.push("duplicate multiplier");
  for (const s of sorted) {
    if (!valid.has(s.multiplier)) problems.push(`unknown multiplier ${s.multiplier}x`);
    if (!(Math.abs(s.line - Math.floor(s.line) - 0.5) < 1e-9) || s.line < 0.5) problems.push(`line ${s.line} must be a half point of at least 0.5`);
  }
  for (let i = 1; i < sorted.length; i++) {
    if (!(sorted[i].line > sorted[i - 1].line)) problems.push("lines must strictly increase with the multiplier");
    const a = sorted[i - 1].fairProbability;
    const b = sorted[i].fairProbability;
    if (a != null && b != null && Number.isFinite(a) && Number.isFinite(b) && !(b < a))
      problems.push("fair probabilities must strictly decrease");
  }
  return [...new Set(problems)];
}

export async function createCard(db: Db, input: CardInput, status: "draft" | "open", now: Date): Promise<CardWithStops> {
  if (status === "open") {
    const problems = stopStructureProblems(input.stops);
    if (problems.length) throw new AppError("validation_failed", `Card is not publishable: ${problems.join("; ")}`, problems);
  }
  try {
    const card = await db.card.create({
      data: {
        gameDay: input.gameDay,
        sport: input.sport,
        league: input.league ?? null,
        externalGameId: input.externalGameId ?? null,
        homeTeam: input.homeTeam,
        awayTeam: input.awayTeam,
        startsAt: input.startsAt,
        playerName: input.playerName,
        externalPlayerId: input.externalPlayerId ?? null,
        playerTeam: input.playerTeam,
        statType: input.statType,
        contextLine: input.contextLine ?? null,
        status,
        oddsSnapshot: json(input.oddsSnapshot),
        selectionTrace: json(input.selectionTrace),
        feedLineCount: input.feedLineCount ?? null,
        createdBy: input.createdBy,
        replacesCardId: input.replacesCardId ?? null,
        configVersion: gameConfig.CONFIG_VERSION,
        publishedAt: status === "open" ? now : null,
        stops: {
          create: input.stops.map((s) => ({
            multiplier: s.multiplier,
            line: s.line,
            fairProbability: s.fairProbability != null && Number.isFinite(s.fairProbability) ? s.fairProbability : null,
            targetProbability: s.targetProbability ?? null,
            source: s.source,
          })),
        },
      },
      include: { stops: { orderBy: { multiplier: "asc" } } },
    });
    await writeAudit(db, {
      actorId: input.createdBy,
      action: status === "open" ? "card.publish" : "card.create_draft",
      entityType: "card",
      entityId: card.id,
      after: card,
    });
    return card;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new AppError("conflict", `A live card already exists for ${input.gameDay}`);
    }
    throw e;
  }
}

export async function getLiveCard(db: Db, gameDay: string): Promise<CardWithStops | null> {
  return db.card.findFirst({
    where: { gameDay, status: { not: "void" } },
    include: { stops: { orderBy: { multiplier: "asc" } } },
  });
}

/** Today's card, or the most recent void card for the day if there is no live one. */
export async function getDisplayCard(db: Db, gameDay: string): Promise<CardWithStops | null> {
  const live = await db.card.findFirst({
    where: { gameDay, status: { in: ["open", "locked", "settled"] } },
    include: { stops: { orderBy: { multiplier: "asc" } } },
  });
  if (live) return live;
  return db.card.findFirst({
    where: { gameDay, status: "void", publishedAt: { not: null } },
    orderBy: { updatedAt: "desc" },
    include: { stops: { orderBy: { multiplier: "asc" } } },
  });
}

export async function publishCard(cardId: string, actorId: string, now: Date): Promise<CardWithStops> {
  return prisma.$transaction(async (tx) => {
    const card = await tx.card.findUnique({ where: { id: cardId }, include: { stops: true } });
    if (!card) throw new AppError("not_found", "Card not found");
    if (card.status !== "draft") throw new AppError("conflict", `Card is ${card.status}, not draft`);
    if (card.startsAt <= now) throw new AppError("validation_failed", "Game has already started");
    const problems = stopStructureProblems(card.stops);
    if (problems.length) throw new AppError("validation_failed", `Card is not publishable: ${problems.join("; ")}`, problems);
    const updated = await tx.card.update({
      where: { id: cardId },
      data: { status: "open", publishedAt: now },
      include: { stops: { orderBy: { multiplier: "asc" } } },
    });
    await writeAudit(tx, { actorId, action: "card.publish", entityType: "card", entityId: cardId, before: card, after: updated });
    return updated;
  });
}

/** Move open cards whose game has started to locked. Idempotent. */
export async function lockDueCards(now: Date): Promise<number> {
  const due = await prisma.card.findMany({ where: { status: "open", startsAt: { lte: now } }, select: { id: true } });
  for (const c of due) {
    await prisma.$transaction(async (tx) => {
      const res = await tx.card.updateMany({ where: { id: c.id, status: "open" }, data: { status: "locked", lockedAt: now } });
      if (res.count) await writeAudit(tx, { actorId: "system", action: "card.lock", entityType: "card", entityId: c.id });
    });
  }
  return due.length;
}

export interface VoidResult {
  card: Card;
  affectedUserIds: string[];
}

/**
 * Void a draft, open or locked card: every pick on it becomes void (streaks
 * unaffected). Settled cards are voided through settlement (re-settle).
 */
export async function voidUnsettledCard(cardId: string, reason: string, actorId: string, now: Date): Promise<VoidResult> {
  return prisma.$transaction(async (tx) => {
    const card = await tx.card.findUnique({ where: { id: cardId } });
    if (!card) throw new AppError("not_found", "Card not found");
    if (card.status === "void") return { card, affectedUserIds: [] };
    if (card.status === "settled") throw new AppError("conflict", "Use re-settlement to void a settled card");
    const picks = await tx.pick.findMany({ where: { cardId }, select: { userId: true } });
    await tx.pick.updateMany({ where: { cardId }, data: { result: "void", pointsAwarded: 0, settledAt: now } });
    const updated = await tx.card.update({ where: { id: cardId }, data: { status: "void", voidReason: reason, settledAt: now } });
    await writeAudit(tx, {
      actorId,
      action: "card.void",
      entityType: "card",
      entityId: cardId,
      before: { status: card.status },
      after: { status: "void", voidReason: reason, picksVoided: picks.length },
    });
    return { card: updated, affectedUserIds: picks.map((p) => p.userId) };
  });
}

export async function editContextLine(cardId: string, contextLine: string, actorId: string): Promise<Card> {
  return prisma.$transaction(async (tx) => {
    const card = await tx.card.findUnique({ where: { id: cardId } });
    if (!card) throw new AppError("not_found", "Card not found");
    if (card.status !== "open" && card.status !== "draft") throw new AppError("conflict", "Only draft or open cards can be edited");
    const updated = await tx.card.update({ where: { id: cardId }, data: { contextLine } });
    await writeAudit(tx, {
      actorId,
      action: "card.edit_context",
      entityType: "card",
      entityId: cardId,
      before: { contextLine: card.contextLine },
      after: { contextLine },
    });
    return updated;
  });
}

/** Edit a draft card's details and stops (lines on an open card only change through replace). */
export async function updateDraftCard(cardId: string, patch: Partial<CardInput>, actorId: string): Promise<CardWithStops> {
  return prisma.$transaction(async (tx) => {
    const card = await tx.card.findUnique({ where: { id: cardId }, include: { stops: true } });
    if (!card) throw new AppError("not_found", "Card not found");
    if (card.status !== "draft") throw new AppError("conflict", "Only draft cards can be edited");
    const { stops, createdBy: _c, replacesCardId: _r, oddsSnapshot, selectionTrace, ...fields } = patch;
    if (stops) {
      await tx.cardStop.deleteMany({ where: { cardId } });
      await tx.cardStop.createMany({
        data: stops.map((s) => ({
          cardId,
          multiplier: s.multiplier,
          line: s.line,
          fairProbability: s.fairProbability != null && Number.isFinite(s.fairProbability) ? s.fairProbability : null,
          targetProbability: s.targetProbability ?? null,
          source: s.source,
        })),
      });
    }
    const updated = await tx.card.update({
      where: { id: cardId },
      data: {
        ...fields,
        ...(oddsSnapshot !== undefined ? { oddsSnapshot: json(oddsSnapshot) } : {}),
        ...(selectionTrace !== undefined ? { selectionTrace: json(selectionTrace) } : {}),
      },
      include: { stops: { orderBy: { multiplier: "asc" } } },
    });
    await writeAudit(tx, { actorId, action: "card.edit_draft", entityType: "card", entityId: cardId, before: card, after: updated });
    return updated;
  });
}

export function isPickable(card: Pick<Card, "status" | "startsAt">, now: Date): boolean {
  return card.status === "open" && now.getTime() < card.startsAt.getTime();
}

export const LIVE_STATUSES: CardStatus[] = ["open", "locked", "settled"];
