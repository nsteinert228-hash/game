import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { json, query, route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { gameDayFor } from "@/lib/gameday";
import { listSeasons, queryLeaderboard } from "@/lib/leaderboard";
import { currentUser } from "@/lib/session";

// The only board is the monthly season. `season` (YYYY-MM) picks a past one.
const Q = z.object({
  season: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  leagueId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
});

export const GET = route(async (req: NextRequest) => {
  const { season, leagueId, page } = query(req, Q);
  const user = await currentUser();
  if (leagueId) {
    if (!user) throw new AppError("unauthorized", "Sign in to view league leaderboards");
    const member = await prisma.leagueMember.findUnique({ where: { leagueId_userId: { leagueId, userId: user.id } } });
    if (!member) throw new AppError("forbidden", "You are not in this league");
  }
  const [lb, seasons] = await Promise.all([
    queryLeaderboard({ gameDay: gameDayFor(new Date()), season, page, leagueId, viewerId: user?.id }),
    listSeasons(),
  ]);
  return json({ ...lb, seasons }, { headers: { "cache-control": user ? "private, no-store" : "public, s-maxage=60" } });
});
