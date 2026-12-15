import type { NextRequest } from "next/server";
import { z } from "zod";
import { json, query, route } from "@/lib/api";
import { getProviders } from "@/lib/providers";
import { SPORTS, type Sport } from "@/lib/providers/types";
import { requireAdmin } from "@/lib/session";

const Q = z.object({
  sport: z.enum(SPORTS as unknown as [Sport, ...Sport[]]).optional(),
  gameDay: z.string().optional(),
  gameId: z.string().optional(),
});

/** Browse the feeds from the manual card editor: schedule for a day, or players with props for a game. */
export const GET = route(async (req: NextRequest) => {
  await requireAdmin();
  const q = query(req, Q);
  const p = getProviders();
  if (q.gameId) return json({ players: await p.odds.listPlayersWithProps(q.gameId) });
  if (q.sport && q.gameDay) return json({ games: await p.stats.getSchedule(q.sport, q.gameDay) });
  return json({ error: { code: "bad_request", message: "Give sport+gameDay or gameId" } }, { status: 400 });
});
