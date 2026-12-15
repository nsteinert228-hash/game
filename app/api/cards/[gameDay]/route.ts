import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { gameDayFor, isGameDay } from "@/lib/gameday";
import { currentUser } from "@/lib/session";
import { myCardState, publicCardForDay } from "@/lib/views";

export const GET = route(async (_req: NextRequest, ctx: { params: Promise<{ gameDay: string }> }) => {
  const { gameDay } = await ctx.params;
  if (!isGameDay(gameDay)) throw new AppError("bad_request", "gameDay must be YYYY-MM-DD");
  const now = new Date();
  if (gameDay > gameDayFor(now)) throw new AppError("not_found", "No card for a future day");
  const card = await publicCardForDay(prisma, gameDay, now);
  if (!card) throw new AppError("not_found", "No card that day");
  const user = await currentUser();
  return json({ gameDay, card, me: user ? await myCardState(prisma, user, card) : null });
});
