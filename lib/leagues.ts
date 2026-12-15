import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";

export const MAX_LEAGUES_PER_USER = 20;
export const MAX_MEMBERS_PER_LEAGUE = 500;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newInviteCode(): string {
  const bytes = crypto.randomBytes(8);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}

async function assertUserLimit(userId: string) {
  const n = await prisma.leagueMember.count({ where: { userId } });
  if (n >= MAX_LEAGUES_PER_USER) throw new AppError("limit_reached", `You can be in at most ${MAX_LEAGUES_PER_USER} leagues`);
}

export async function createLeague(userId: string, name: string) {
  await assertUserLimit(userId);
  for (let i = 0; i < 5; i++) {
    try {
      return await prisma.league.create({
        data: { name, inviteCode: newInviteCode(), ownerId: userId, members: { create: { userId } } },
      });
    } catch (e) {
      if (i === 4) throw e;
    }
  }
  throw new AppError("internal", "Could not create league");
}

export async function joinLeague(userId: string, inviteCode: string) {
  const league = await prisma.league.findUnique({ where: { inviteCode: inviteCode.trim().toUpperCase() } });
  if (!league) throw new AppError("not_found", "No league with that code");
  const existing = await prisma.leagueMember.findUnique({ where: { leagueId_userId: { leagueId: league.id, userId } } });
  if (existing) return league;
  await assertUserLimit(userId);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "League" WHERE id = ${league.id}::uuid FOR UPDATE`;
    const n = await tx.leagueMember.count({ where: { leagueId: league.id } });
    if (n >= MAX_MEMBERS_PER_LEAGUE) throw new AppError("limit_reached", "This league is full");
    await tx.leagueMember.create({ data: { leagueId: league.id, userId } });
    return league;
  });
}
