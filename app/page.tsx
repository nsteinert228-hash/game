import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import { gameDayFor } from "@/lib/gameday";
import { publicCardForDay } from "@/lib/views";
import { Today } from "@/components/Today";

export const dynamic = "force-dynamic";

// The public card is shared by every visitor: cache it briefly; the caller's
// own pick and eligibility are fetched separately by the client.
const cachedCard = unstable_cache(
  async (gameDay: string) => publicCardForDay(prisma, gameDay, new Date()),
  ["today-card"],
  { revalidate: 15, tags: ["today-card"] },
);

export default async function TodayPage() {
  const gameDay = gameDayFor(new Date());
  const card = await cachedCard(gameDay);
  return <Today initial={{ gameDay, card, me: null }} />;
}
