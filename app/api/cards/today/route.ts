import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, route } from "@/lib/api";
import { gameDayFor } from "@/lib/gameday";
import { currentUser } from "@/lib/session";
import { myCardState, publicCardForDay } from "@/lib/views";

export const dynamic = "force-dynamic";

/**
 * Today's card, its stops, and (when signed in) the caller's pick and
 * eligibility. Anonymous responses are cacheable at the edge.
 */
export const GET = route(async (req: NextRequest) => {
  const now = new Date();
  const gameDay = gameDayFor(now);
  const card = await publicCardForDay(prisma, gameDay, now);
  const wantsPersonal = req.nextUrl.searchParams.get("public") !== "1";
  const user = wantsPersonal ? await currentUser() : null;
  if (!user) {
    return json({ gameDay, card, me: null }, { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=120" } });
  }
  const me = await myCardState(prisma, user, card);
  return json({ gameDay, card, me }, { headers: { "cache-control": "private, no-store" } });
});
