import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import { getDisplayCard } from "@/lib/cards";
import { cardView } from "@/lib/views";
import { getPortrait } from "@/lib/portrait";
import { getProviders } from "@/lib/providers";
import type { StatType } from "@/config/game";

// Share the published card lookup across the page and the stats endpoint.
// Keep provider IDs server-side and never cache personal state here.
export const cachedCard = unstable_cache(async (day: string) => {
  const row = await getDisplayCard(prisma, day);
  if (!row) return null;
  const [card, portrait] = await Promise.all([
    cardView(prisma, row, new Date()),
    row.sport === "nba" ? getPortrait(row.playerTeam, row.playerName).catch(() => null) : null,
  ]);
  return { card, portrait, player: row.externalPlayerId, game: row.externalGameId };
}, ["published-card-v2"], { revalidate: 15, tags: ["today-card"] });

const history = unstable_cache(async (player: string, stat: StatType, day: string) =>
  getProviders().stats.getGameLog?.(player, stat, day) ?? [], ["card-history"], { revalidate: 3600 });

export async function recentGames(snapshot: Awaited<ReturnType<typeof cachedCard>>) {
  if (!snapshot?.player || snapshot.card.sport !== "nba" || snapshot.card.status === "void") return [];
  const { player, card } = snapshot;
  return history(player, card.statType as StatType, card.gameDay).catch(() => []);
}
