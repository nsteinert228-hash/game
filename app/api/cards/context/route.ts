import { cachedCard, recentGames } from "@/lib/today-card";
import { unstable_cache } from "next/cache";
import { json, route } from "@/lib/api";
import { gameDayFor } from "@/lib/gameday";
import { getProviders } from "@/lib/providers";
import { liveReading, type CardContext } from "@/lib/card-context";
import type { StatType } from "@/config/game";

// Share feed reads across viewers without slowing down pick submission or settlement.
const live = unstable_cache(async (game: string, player: string, stat: StatType) =>
  liveReading(getProviders().stats, game, player, stat), ["card-live"], { revalidate: 25 });

export const GET = route(async () => {
  const now = new Date();
  const snapshot = await cachedCard(gameDayFor(now));
  if (!snapshot?.player || snapshot.card.sport !== "nba" || snapshot.card.status === "void") return json(null);
  const { card, player, game, portrait } = snapshot;
  const [games, reading] = await Promise.all([
    recentGames(snapshot),
    game && card.status === "locked" && now >= new Date(card.startsAt)
      ? live(game, player, card.statType as StatType).catch(() => null) : null,
  ]);
  return json({ cardId: card.id, games, portrait, live: reading } satisfies CardContext,
    { headers: { "cache-control": "no-store" } });
});
