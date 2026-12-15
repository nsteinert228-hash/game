import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { json, query, route } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { statLabel } from "@/lib/views";

const Q = z.object({ page: z.coerce.number().int().min(1).default(1) });
const PAGE = 20;

export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const { page } = query(req, Q);
  const [total, picks] = await Promise.all([
    prisma.pick.count({ where: { userId: user.id } }),
    prisma.pick.findMany({
      where: { userId: user.id },
      include: { card: true, cardStop: true },
      orderBy: [{ card: { gameDay: "desc" } }],
      skip: (page - 1) * PAGE,
      take: PAGE,
    }),
  ]);
  return json({
    page,
    pageSize: PAGE,
    total,
    items: picks.map((p) => ({
      pickId: p.id,
      gameDay: p.card.gameDay,
      playerName: p.card.playerName,
      matchup: `${p.card.awayTeam} @ ${p.card.homeTeam}`,
      stat: statLabel(p.card.statType).plural,
      line: p.cardStop.line,
      multiplier: p.cardStop.multiplier,
      finalStatValue: p.card.status === "settled" ? p.card.finalStatValue : null,
      cardStatus: p.card.status,
      result: p.result,
      points: p.pointsAwarded,
      tierAtPick: p.tierAtPick,
      streakStepsAfter: p.streakStepsAfter,
    })),
  });
});
