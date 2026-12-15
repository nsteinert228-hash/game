import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, json, route } from "@/lib/api";
import { computeLinesFromFeed } from "@/lib/admin";
import { STAT_TYPES } from "@/config/game";
import { stopStructureProblems } from "@/lib/cards";
import { requireAdmin } from "@/lib/session";

const Body = z.object({
  externalGameId: z.string().min(1),
  externalPlayerId: z.string().min(1),
  statType: z.enum(STAT_TYPES as unknown as [string, ...string[]]),
});

/** Preview stops computed from the odds feed before a card exists (manual editor). */
export const POST = route(async (req: NextRequest) => {
  await requireAdmin();
  const input = await body(req, Body);
  const r = await computeLinesFromFeed(input);
  return json({ stops: r.stops, feedLineCount: r.feedLineCount, problems: stopStructureProblems(r.stops) });
});
