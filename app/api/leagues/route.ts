import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { body, json, route } from "@/lib/api";
import { appUrl } from "@/lib/email";
import { createLeague } from "@/lib/leagues";
import { requireUser } from "@/lib/session";

export const GET = route(async () => {
  const user = await requireUser();
  const memberships = await prisma.leagueMember.findMany({
    where: { userId: user.id },
    include: { league: { include: { _count: { select: { members: true } } } } },
    orderBy: { joinedAt: "asc" },
  });
  return json({
    leagues: memberships.map((m) => ({
      id: m.league.id,
      name: m.league.name,
      inviteCode: m.league.inviteCode,
      inviteUrl: appUrl(`/leagues/join/${m.league.inviteCode}`),
      members: m.league._count.members,
      isOwner: m.league.ownerId === user.id,
    })),
  });
});

const Create = z.object({ name: z.string().trim().min(3).max(40) });

export const POST = route(async (req: NextRequest) => {
  const user = await requireUser();
  const { name } = await body(req, Create);
  const league = await createLeague(user.id, name);
  return json({ league: { id: league.id, name: league.name, inviteCode: league.inviteCode, inviteUrl: appUrl(`/leagues/join/${league.inviteCode}`) } }, { status: 201 });
});
