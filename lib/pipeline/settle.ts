/**
 * settle-cards (spec 3A.5): settle or void locked cards once the feed is
 * final, stable and plausible; hold and alert otherwise.
 */
import { gameConfig, type StatType } from "@/config/game";
import { pipelineConfig as P } from "@/config/pipeline";
import { prisma } from "@/lib/db";
import { raiseAlert } from "@/lib/alerts";
import { writeAudit, SYSTEM_ACTOR } from "@/lib/audit";
import { gameDayEnd } from "@/lib/gameday";
import { settleCard } from "@/lib/settlement";
import type { Providers, Sport } from "@/lib/providers/types";
import type { Card } from "@prisma/client";

export interface SettleAction {
  cardId: string;
  action: "settled" | "voided" | "waiting" | "held" | "manual_only";
  detail?: string;
}

interface Probe {
  value: number;
  at: string;
}

export function holdDeadline(card: Pick<Card, "startsAt" | "sport">): Date {
  return new Date(card.startsAt.getTime() + P.TYPICAL_GAME_MINUTES[card.sport as Sport] * 60000 + P.HOLD_AFTER_HOURS * 3600000);
}

async function checkHold(card: Card, now: Date, why: string): Promise<SettleAction | null> {
  if (now < holdDeadline(card)) return null;
  if (!card.heldAt) {
    await prisma.card.update({ where: { id: card.id }, data: { heldAt: now } });
    await writeAudit(prisma, { actorId: SYSTEM_ACTOR, action: "card.settlement_held", entityType: "card", entityId: card.id, after: { why } });
  }
  await raiseAlert("settlement_held", `settlement_held:${card.id}`, `Settlement held for ${card.gameDay} (${card.playerName}): ${why}. Settle it by hand in /admin.`);
  return { cardId: card.id, action: "held", detail: why };
}

export async function settleLockedCards(now: Date, providers: Providers): Promise<SettleAction[]> {
  const cards = await prisma.card.findMany({ where: { status: "locked" } });
  const actions: SettleAction[] = [];
  for (const card of cards) {
    actions.push(await settleOne(card, now, providers));
  }
  return actions;
}

async function settleOne(card: Card, now: Date, providers: Providers): Promise<SettleAction> {
  const wait = async (detail: string): Promise<SettleAction> => (await checkHold(card, now, detail)) ?? { cardId: card.id, action: "waiting", detail };
  if (!card.externalGameId || !card.externalPlayerId) {
    return (await checkHold(card, now, "manual card")) ?? { cardId: card.id, action: "manual_only" };
  }

  let status;
  try {
    status = await providers.stats.getGameStatus(card.externalGameId);
  } catch (e) {
    return wait(`status fetch failed: ${(e as Error).message}`);
  }

  if (status.status === "cancelled" || ((status.status === "postponed" || status.status === "suspended") && now >= gameDayEnd(card.gameDay))) {
    await settleCard(card.id, { kind: "void", reason: `game ${status.status}` }, { actorId: SYSTEM_ACTOR, now });
    return { cardId: card.id, action: "voided", detail: `game ${status.status}` };
  }
  if (status.status !== "final") return wait(`game ${status.status}`);

  if (!card.finalSeenAt) {
    await prisma.card.update({ where: { id: card.id }, data: { finalSeenAt: now } });
    return wait("final first seen");
  }
  if (now.getTime() - card.finalSeenAt.getTime() < gameConfig.SETTLE_DELAY_MINUTES * 60000) return wait("settle delay");

  let stat;
  try {
    stat = await providers.stats.getPlayerStat(card.externalGameId, card.externalPlayerId, card.statType as StatType);
  } catch (e) {
    return wait(`stat fetch failed: ${(e as Error).message}`);
  }
  if (!stat.participated) {
    await settleCard(card.id, { kind: "void", reason: "player did not play" }, { actorId: SYSTEM_ACTOR, now });
    return { cardId: card.id, action: "voided", detail: "player did not play" };
  }
  const v = stat.value;
  const ceiling = P.STAT_CEILING[card.statType as StatType];
  if (v == null || !Number.isFinite(v) || v < 0 || (ceiling != null && v >= ceiling)) {
    return wait(`implausible value ${v}`);
  }

  // Two fetches at least SETTLE_CONFIRM_GAP_MINUTES apart must agree.
  const probe = card.settlementProbe as Probe | null;
  if (!probe || probe.value !== v) {
    await prisma.card.update({ where: { id: card.id }, data: { settlementProbe: { value: v, at: now.toISOString() } } });
    return wait(probe ? `value changed ${probe.value} -> ${v}` : "first stat fetch");
  }
  if (now.getTime() - Date.parse(probe.at) < P.SETTLE_CONFIRM_GAP_MINUTES * 60000) return wait("awaiting confirmation fetch");

  await settleCard(card.id, { kind: "value", value: v }, { actorId: SYSTEM_ACTOR, now });
  return { cardId: card.id, action: "settled", detail: String(v) };
}
