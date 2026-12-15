import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { json, query, route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { gameDayFor } from "@/lib/gameday";
import { queryLeaderboard } from "@/lib/leaderboard";
import { currentUser } from "@/lib/session";

const Q = z.object({
  // "month" is accepted as an alias: seasons are calendar months.
  period: z.preprocess((v) => (v === "month" ? "season" : v), z.enum(["week", "season", "all"]).default("week")),
  leagueId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
});

export const GET = route(async (req: NextRequest) => {
  const { period, leagueId, page } = query(req, Q);
  const user = await currentUser();
  if (leagueId) {
    if (!user) throw new AppError("unauthorized", "Sign in to view league leaderboards");
    const member = await prisma.leagueMember.findUnique({ where: { leagueId_userId: { leagueId, userId: user.id } } });
    if (!member) throw new AppError("forbidden", "You are not in this league");
  }
  const lb = await queryLeaderboard({ period, gameDay: gameDayFor(new Date()), page, leagueId, viewerId: user?.id });
  return json(lb, { headers: { "cache-control": user ? "private, no-store" : "public, s-maxage=60" } });
});
