import type { NextRequest } from "next/server";
import { z } from "zod";
import { json, query, route } from "@/lib/api";
import { gameDayFor } from "@/lib/gameday";
import { listSeasons, queryLeaderboard } from "@/lib/leaderboard";
import { currentUser } from "@/lib/session";

// One public leaderboard for everyone, per monthly season. `season` (YYYY-MM) picks a past one.
const Q = z.object({
  season: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

export const GET = route(async (req: NextRequest) => {
  const { season, page } = query(req, Q);
  const user = await currentUser();
  const [lb, seasons] = await Promise.all([
    queryLeaderboard({ gameDay: gameDayFor(new Date()), season, page, viewerId: user?.id }),
    listSeasons(),
  ]);
  return json({ ...lb, seasons }, { headers: { "cache-control": user ? "private, no-store" : "public, s-maxage=60" } });
});
