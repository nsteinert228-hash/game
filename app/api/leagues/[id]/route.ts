import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, route } from "@/lib/api";
import { appUrl } from "@/lib/email";
import { AppError } from "@/lib/errors";
import { requireUser } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

async function load(id: string, userId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError("not_found", "League not found");
  const league = await prisma.league.findUnique({ where: { id }, include: { _count: { select: { members: true } } } });
  if (!league) throw new AppError("not_found", "League not found");
  const member = await prisma.leagueMember.findUnique({ where: { leagueId_userId: { leagueId: id, userId } } });
  return { league, member };
}

export const GET = route(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const { league, member } = await load(id, user.id);
  if (!member) throw new AppError("forbidden", "You are not in this league");
  return json({
    league: {
      id: league.id,
      name: league.name,
      inviteCode: league.inviteCode,
      inviteUrl: appUrl(`/leagues/join/${league.inviteCode}`),
      members: league._count.members,
      isOwner: league.ownerId === user.id,
    },
  });
});

/** Owner: delete the league. Member: leave it. */
export const DELETE = route(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const { league, member } = await load(id, user.id);
  if (league.ownerId === user.id) {
    await prisma.league.delete({ where: { id } });
    return json({ deleted: true });
  }
  if (!member) throw new AppError("forbidden", "You are not in this league");
  await prisma.leagueMember.delete({ where: { id: member.id } });
  return json({ left: true });
});
