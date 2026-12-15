/**
 * Settlement (spec 2.7). Idempotent: settling twice with the same input
 * changes nothing. Re-settlement recomputes every affected user from their
 * full pick history through the same code path as scripts/recompute-user.ts.
 */
import { prisma, type Tx } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { recomputeUser } from "@/lib/recompute";
import { isHit } from "@/lib/scoring";
import type { PickResult } from "@prisma/client";

export type SettlementInput = { kind: "value"; value: number } | { kind: "void"; reason: string };

export interface SettlementPreview {
  cardId: string;
  previousStatus: string;
  newStatus: "settled" | "void";
  finalStatValue: number | null;
  picksAffected: number;
  results: Record<PickResult, number>;
  stopOutcomes: { multiplier: number; line: number; hit: boolean | null }[];
  changed: boolean;
}

export interface SettleOptions {
  actorId: string;
  now?: Date;
  dryRun?: boolean;
  /** Allow settling an open card (admin only; e.g. a game that started early). */
  allowOpen?: boolean;
}

export async function settleCard(cardId: string, input: SettlementInput, opts: SettleOptions): Promise<SettlementPreview> {
  const now = opts.now ?? new Date();
  if (input.kind === "value" && (!Number.isFinite(input.value) || input.value < 0)) {
    throw new AppError("bad_request", "Final stat must be a non-negative number");
  }

  const run = async (tx: Tx): Promise<SettlementPreview> => {
    await tx.$queryRaw`SELECT id FROM "Card" WHERE id = ${cardId}::uuid FOR UPDATE`;
    const card = await tx.card.findUnique({ where: { id: cardId }, include: { stops: true, picks: true } });
    if (!card) throw new AppError("not_found", "Card not found");
    const allowed = ["locked", "settled", "void", ...(opts.allowOpen ? ["open"] : [])];
    if (!allowed.includes(card.status)) throw new AppError("conflict", `Cannot settle a ${card.status} card`);
    if (card.status === "void" && card.publishedAt === null) throw new AppError("conflict", "Card was never published");
    if (card.status === "void" && input.kind === "value") {
      // Re-settling a voided card is allowed only if no live card replaced it on that day.
      const live = await tx.card.findFirst({ where: { gameDay: card.gameDay, status: { not: "void" }, id: { not: card.id } } });
      if (live) throw new AppError("conflict", "Another live card exists for this game day");
    }

    const newStatus = input.kind === "value" ? ("settled" as const) : ("void" as const);
    const finalStatValue = input.kind === "value" ? input.value : null;
    const stopById = new Map(card.stops.map((s) => [s.id, s]));
    const resultFor = (cardStopId: string): PickResult =>
      input.kind === "void" ? "void" : isHit(stopById.get(cardStopId)!.line, input.value) ? "hit" : "miss";

    const results: Record<PickResult, number> = { pending: 0, hit: 0, miss: 0, void: 0 };
    for (const p of card.picks) results[resultFor(p.cardStopId)]++;
    const stopOutcomes = [...card.stops]
      .sort((a, b) => a.multiplier - b.multiplier)
      .map((s) => ({ multiplier: s.multiplier, line: s.line, hit: input.kind === "value" ? isHit(s.line, input.value) : null }));

    const changed =
      card.status !== newStatus ||
      card.finalStatValue !== finalStatValue ||
      card.picks.some((p) => p.result !== resultFor(p.cardStopId));

    const preview: SettlementPreview = {
      cardId,
      previousStatus: card.status,
      newStatus,
      finalStatValue,
      picksAffected: card.picks.length,
      results,
      stopOutcomes,
      changed,
    };
    if (opts.dryRun || !changed) return preview;

    const resettle = card.status === "settled" || card.status === "void";
    await tx.card.update({
      where: { id: cardId },
      data: {
        status: newStatus,
        finalStatValue,
        voidReason: input.kind === "void" ? input.reason : null,
        settledAt: now,
        heldAt: null,
      },
    });
    // Hit or miss for every stop, not only the picked ones (line-depth logging).
    for (const s of card.stops) {
      if (input.kind === "value") {
        const hit = isHit(s.line, input.value);
        await tx.stopOutcome.upsert({ where: { cardStopId: s.id }, create: { cardStopId: s.id, hit }, update: { hit } });
      } else {
        await tx.stopOutcome.deleteMany({ where: { cardStopId: s.id } });
      }
    }
    for (const r of ["hit", "miss", "void"] as const) {
      const ids = card.picks.filter((p) => resultFor(p.cardStopId) === r).map((p) => p.id);
      if (ids.length) await tx.pick.updateMany({ where: { id: { in: ids } }, data: { result: r } });
    }
    const userIds = [...new Set(card.picks.map((p) => p.userId))];
    for (const userId of userIds) await recomputeUser(tx, userId, now);

    await writeAudit(tx, {
      actorId: opts.actorId,
      action: input.kind === "void" ? (resettle ? "card.resettle_void" : "card.void") : resettle ? "card.resettle" : "card.settle",
      entityType: "card",
      entityId: cardId,
      before: { status: card.status, finalStatValue: card.finalStatValue, voidReason: card.voidReason },
      after: { status: newStatus, finalStatValue, voidReason: input.kind === "void" ? input.reason : null, results, usersRecomputed: userIds.length },
    });
    return preview;
  };

  return prisma.$transaction(run, { timeout: 60000 });
}
