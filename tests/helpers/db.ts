import { prisma } from "@/lib/db";
import { createCard, type CardInput } from "@/lib/cards";

export async function resetDb(): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
}

let n = 0;
export async function makeUser(over: Partial<{ email: string; displayName: string; role: "player" | "admin"; verified: boolean }> = {}) {
  n++;
  return prisma.user.create({
    data: {
      email: over.email ?? `user${n}-${Date.now()}@example.com`,
      displayName: over.displayName ?? `user${n}_${Math.floor(Math.random() * 1e6)}`,
      dateOfBirth: new Date("1990-01-01"),
      region: "NY",
      ageConfirmedAt: new Date(),
      emailVerified: over.verified === false ? null : new Date(),
      role: over.role ?? "player",
    },
  });
}

export const STANDARD_STOPS: CardInput["stops"] = [
  { multiplier: 0.5, line: 18.5, fairProbability: 0.85, source: "feed" },
  { multiplier: 1, line: 27.5, fairProbability: 0.5, source: "feed" },
  { multiplier: 2, line: 33.5, fairProbability: 0.25, source: "feed" },
  { multiplier: 3, line: 36.5, fairProbability: 0.165, source: "feed" },
  { multiplier: 4, line: 39.5, fairProbability: 0.125, source: "feed" },
  { multiplier: 5, line: 40.5, fairProbability: 0.1, source: "feed" },
];

export async function makeCard(gameDay: string, startsAt: Date, over: Partial<CardInput> = {}, now = new Date(startsAt.getTime() - 8 * 3600000)) {
  return createCard(
    prisma,
    {
      gameDay,
      sport: "nba",
      homeTeam: "Home",
      awayTeam: "Away",
      startsAt,
      playerName: "Test Player",
      playerTeam: "Home",
      statType: "points",
      stops: STANDARD_STOPS,
      createdBy: "system",
      ...over,
    },
    "open",
    now,
  );
}
