import type { NextRequest } from "next/server";
import { previewPick } from "@/lib/scoring";
import { rulesForCard } from "@/config/game";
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
  // Compare with published standings only. No other pending results enter this estimate.
  const stop = card?.stops.find(s => s.id === me.pick?.cardStopId);
  if (card?.status === "locked" && stop && me.pick?.result === "pending" && user.emailVerified) {
    const hit = previewPick(me.streak, stop.multiplier, rulesForCard(card.configVersion));
    me.rankOnHit = 1 + await prisma.leaderboardEntry.count({
      where: {
        period: "season", periodKey: me.streak.season, points: { gt: me.streak.totalPoints + hit.points },
        userId: { not: user.id }, user: { deletedAt: null, emailVerified: { not: null }, displayName: { not: null } },
      },
    });
  }
  return json({ gameDay, card, me }, { headers: { "cache-control": "private, no-store" } });
});
