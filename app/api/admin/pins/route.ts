import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { body, json, route } from "@/lib/api";
import { assertFutureOrToday } from "@/lib/admin";
import { writeAudit } from "@/lib/audit";
import { STAT_TYPES } from "@/config/game";
import { AppError } from "@/lib/errors";
import { gameDayFor, isGameDay } from "@/lib/gameday";
import { SPORTS, type Sport } from "@/lib/providers/types";
import { requireAdmin } from "@/lib/session";

export const GET = route(async () => {
  await requireAdmin();
  return json({ pins: await prisma.cardPin.findMany({ where: { gameDay: { gte: gameDayFor(new Date()) } }, orderBy: { gameDay: "asc" } }) });
});

const Pin = z.object({
  gameDay: z.string().refine(isGameDay),
  sport: z.enum(SPORTS as unknown as [Sport, ...Sport[]]),
  externalGameId: z.string().min(1),
  externalPlayerId: z.string().min(1),
  statType: z.enum(STAT_TYPES as unknown as [string, ...string[]]),
});

export const POST = route(async (req: NextRequest) => {
  const admin = await requireAdmin();
  const input = await body(req, Pin);
  assertFutureOrToday(input.gameDay);
  const live = await prisma.card.findFirst({ where: { gameDay: input.gameDay, status: { not: "void" } } });
  if (live) throw new AppError("conflict", "That day already has a card; replace it instead");
  const pin = await prisma.cardPin.upsert({
    where: { gameDay: input.gameDay },
    create: { ...input, createdBy: admin.id },
    update: { ...input, createdBy: admin.id },
  });
  await writeAudit(prisma, { actorId: admin.id, action: "pin.set", entityType: "pin", entityId: input.gameDay, after: pin });
  return json({ pin }, { status: 201 });
});

export const DELETE = route(async (req: NextRequest) => {
  const admin = await requireAdmin();
  const gameDay = req.nextUrl.searchParams.get("gameDay") ?? "";
  if (!isGameDay(gameDay)) throw new AppError("bad_request", "gameDay required");
  const before = await prisma.cardPin.findUnique({ where: { gameDay } });
  await prisma.cardPin.deleteMany({ where: { gameDay } });
  await writeAudit(prisma, { actorId: admin.id, action: "pin.remove", entityType: "pin", entityId: gameDay, before });
  return json({ ok: true });
});
