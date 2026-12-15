import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import { gameDayFor } from "@/lib/gameday";
import { publicCardForDay } from "@/lib/views";
import { getPortrait } from "@/lib/portrait";
import { Today } from "@/components/Today";

export const dynamic = "force-dynamic";

// The public card is shared by every visitor: cache it briefly; the caller's
// own pick and eligibility are fetched separately by the client.
const cachedCard = unstable_cache(
  async (gameDay: string) => {
    const card = await publicCardForDay(prisma, gameDay, new Date());
    // Keep the poster available even when the separate game-log request fails.
    const portrait = card?.sport === "nba"
      ? await getPortrait(card.playerTeam, card.playerName).catch(() => null)
      : null;
    return { card, portrait };
  },
  ["today-card-with-portrait"],
  { revalidate: 15, tags: ["today-card"] },
);

export default async function TodayPage() {
  const gameDay = gameDayFor(new Date());
  const { card, portrait } = await cachedCard(gameDay);
  return <Today initialPortrait={portrait} initial={{ gameDay, card, me: null }} />;
}
