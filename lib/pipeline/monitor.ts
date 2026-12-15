/**
 * monitor-card (spec 3A.4): track start-time changes, injuries and
 * postponements on the open card; replace or void it.
 */
import { pipelineConfig as P } from "@/config/pipeline";
import { prisma } from "@/lib/db";
import { voidUnsettledCard, type CardWithStops } from "@/lib/cards";
import { raiseAlert } from "@/lib/alerts";
import { writeAudit, SYSTEM_ACTOR } from "@/lib/audit";
import { notifyPickersOfVoid } from "@/lib/notify";
import { generateCard } from "@/lib/pipeline/generate";
import type { Providers } from "@/lib/providers/types";
import type { Card } from "@prisma/client";

export interface MonitorAction {
  cardId: string;
  action: "none" | "start_time_updated" | "replaced" | "voided" | "replacement_failed";
  reason?: string;
  replacementCardId?: string;
}

const RULED_OUT_GAME = new Set(["postponed", "cancelled", "suspended"]);

/** Void a card and, if allowed, publish a replacement. Shared with the admin "replace" action. */
export async function voidAndReplace(
  card: Card,
  reason: string,
  opts: { now: Date; providers: Providers; actorId: string; tryReplace: boolean; exclude: { gameIds?: string[]; playerIds?: string[] } },
): Promise<{ replacement: CardWithStops | null; affected: number }> {
  const { affectedUserIds } = await voidUnsettledCard(card.id, reason, opts.actorId, opts.now);
  let replacement: CardWithStops | null = null;
  if (opts.tryReplace) {
    const r = await generateCard({
      now: opts.now,
      providers: opts.providers,
      gameDay: card.gameDay,
      force: true,
      exclude: opts.exclude,
      replacesCardId: card.id,
    });
    if (r.status === "published" && r.card) replacement = r.card;
  }
  await notifyPickersOfVoid(affectedUserIds, card, replacement);
  await raiseAlert(
    replacement ? "card_replaced" : "card_voided",
    `${replacement ? "card_replaced" : "card_voided"}:${card.id}`,
    replacement
      ? `Card ${card.gameDay} (${card.playerName}) was voided (${reason}) and replaced with ${replacement.playerName} ${replacement.statType}. ${affectedUserIds.length} picks cleared.`
      : `Card ${card.gameDay} (${card.playerName}) was voided: ${reason}. ${affectedUserIds.length} picks voided.`,
  );
  return { replacement, affected: affectedUserIds.length };
}

export async function replacementsUsed(gameDay: string): Promise<number> {
  return prisma.card.count({ where: { gameDay, replacesCardId: { not: null } } });
}

export async function monitorOpenCards(now: Date, providers: Providers): Promise<MonitorAction[]> {
  const cards = await prisma.card.findMany({ where: { status: "open", externalGameId: { not: null } } });
  const actions: MonitorAction[] = [];
  for (let card of cards) {
    const gameId = card.externalGameId!;
    const status = await providers.stats.getGameStatus(gameId);

    if (Date.parse(status.startsAt) !== card.startsAt.getTime()) {
      const updated = await prisma.card.update({ where: { id: card.id }, data: { startsAt: new Date(status.startsAt) } });
      await writeAudit(prisma, {
        actorId: SYSTEM_ACTOR,
        action: "card.start_time_changed",
        entityType: "card",
        entityId: card.id,
        before: { startsAt: card.startsAt },
        after: { startsAt: updated.startsAt },
      });
      card = updated;
      actions.push({ cardId: card.id, action: "start_time_updated" });
    }

    let reason: string | null = null;
    let exclude: { gameIds?: string[]; playerIds?: string[] } = {};
    if (RULED_OUT_GAME.has(status.status)) {
      reason = `game ${status.status}`;
      exclude = { gameIds: [gameId] };
    } else if (card.externalPlayerId) {
      const injuries = await providers.stats.getInjuryReport(gameId);
      const entry = injuries.find((i) => i.playerId === card.externalPlayerId);
      if (entry?.status === "out") {
        reason = "player ruled out";
        exclude = { playerIds: [card.externalPlayerId] };
      }
    }
    if (!reason) {
      if (!actions.some((a) => a.cardId === card.id)) actions.push({ cardId: card.id, action: "none" });
      continue;
    }

    const minutesToLock = (card.startsAt.getTime() - now.getTime()) / 60000;
    const canReplace =
      minutesToLock > P.REPLACE_MIN_MINUTES_BEFORE_LOCK && (await replacementsUsed(card.gameDay)) < P.MAX_REPLACEMENTS_PER_DAY;
    // Also exclude the voided card's game/player from the replacement candidates when the game itself is fine.
    const { replacement } = await voidAndReplace(card, reason, {
      now,
      providers,
      actorId: SYSTEM_ACTOR,
      tryReplace: canReplace,
      exclude,
    });
    actions.push({
      cardId: card.id,
      action: replacement ? "replaced" : canReplace ? "replacement_failed" : "voided",
      reason,
      replacementCardId: replacement?.id,
    });
  }
  return actions;
}
