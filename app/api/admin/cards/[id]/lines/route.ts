import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { body, json, route } from "@/lib/api";
import { StopSchema, computeLinesFromFeed } from "@/lib/admin";
import { stopStructureProblems, updateDraftCard } from "@/lib/cards";
import { AppError } from "@/lib/errors";
import { requireAdmin } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.discriminatedUnion("source", [
  z.object({ source: z.literal("feed"), save: z.boolean().default(true) }),
  z.object({ source: z.literal("manual"), stops: z.array(StopSchema).min(1).max(6), save: z.boolean().default(true) }),
]);

/** Fetch odds and compute stops (or take hand-typed lines) for a draft card. */
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const input = await body(req, Body);
  const card = await prisma.card.findUnique({ where: { id } });
  if (!card) throw new AppError("not_found", "Card not found");
  if (card.status !== "draft") throw new AppError("conflict", "Lines on a published card only change through replace");
  if (input.source === "feed") {
    const r = await computeLinesFromFeed(card);
    if (input.save) await updateDraftCard(id, { stops: r.stops, oddsSnapshot: r.oddsSnapshot, feedLineCount: r.feedLineCount }, admin.id);
    return json({ stops: r.stops, feedLineCount: r.feedLineCount, problems: stopStructureProblems(r.stops) });
  }
  const stops = input.stops.map((s) => ({ ...s, source: "manual" as const }));
  if (input.save) await updateDraftCard(id, { stops }, admin.id);
  return json({ stops, problems: stopStructureProblems(stops) });
});
