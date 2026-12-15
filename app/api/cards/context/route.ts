import { getPortrait } from "@/lib/portrait";
import { unstable_cache } from "next/cache";
import { json, route } from "@/lib/api";
import { prisma } from "@/lib/db";
import { gameDayFor } from "@/lib/gameday";
import { getDisplayCard } from "@/lib/cards";
import { getProviders } from "@/lib/providers";
import { liveReading, type CardContext } from "@/lib/card-context";
import type { StatType } from "@/config/game";

// Share feed reads across viewers without slowing down pick submission or settlement.
const history = unstable_cache(async (player: string, stat: StatType, day: string) =>
  getProviders().stats.getGameLog?.(player, stat, day) ?? [], ["card-history"], { revalidate: 3600 });
const live = unstable_cache(async (game: string, player: string, stat: StatType) =>
  liveReading(getProviders().stats, game, player, stat), ["card-live"], { revalidate: 25 });

export const GET = route(async () => {
  const now = new Date();
  const card = await getDisplayCard(prisma, gameDayFor(now));
  if (!card || card.sport !== "nba" || !card.externalPlayerId || card.status === "void") return json(null);
  const { externalGameId, externalPlayerId, gameDay } = card;
  const stat = card.statType as StatType;
  const [games, reading, portrait] = await Promise.all([
    history(externalPlayerId, stat, gameDay).catch(() => []),
    externalGameId && card.status === "locked" && now >= card.startsAt
      ? live(externalGameId, externalPlayerId, stat).catch(() => null) : null,
    getPortrait(card.playerTeam, card.playerName).catch(() => null),
  ]);
  return json({ cardId: card.id, games, portrait, live: reading } satisfies CardContext,
    { headers: { "cache-control": "no-store" } });
});
