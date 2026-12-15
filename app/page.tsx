import { gameDayFor } from "@/lib/gameday";
import { cachedCard, recentGames } from "@/lib/today-card";
import { Today } from "@/components/Today";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const gameDay = gameDayFor(new Date());
  const snapshot = await cachedCard(gameDay);
  // A slow stats provider must never hold up the pick form.
  const games = await Promise.race([
    recentGames(snapshot),
    new Promise<[]>(resolve => setTimeout(() => resolve([]), 1200)),
  ]);
  return <Today initialPortrait={snapshot?.portrait} initialGames={games}
    initial={{ gameDay, card: snapshot?.card ?? null, me: null }} />;
}
