/**
 * Database helper for the Playwright suite, run with tsx in a child process so
 * the test runner does not need the app's module aliases.
 *   reset            → migrate, truncate, publish today's card; prints {cardId, gameDay}
 *   make-admin EMAIL → give a user the admin role
 *   start-game ID    → move the card's start into the past and run the lock job
 */
import { execSync } from "node:child_process";

const url = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/balluptop_e2e";
process.env.DATABASE_URL = url;

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "reset") execSync("npx prisma migrate deploy", { stdio: "ignore", env: process.env });
  const { prisma } = await import("@/lib/db");
  const { createCard, lockDueCards } = await import("@/lib/cards");
  const { gameDayFor, gameDayEnd } = await import("@/lib/gameday");
  try {
    if (cmd === "reset") {
      const tables = await prisma.$queryRaw<{ tablename: string }[]>`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
      await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
      const now = new Date();
      const gameDay = gameDayFor(now);
      const startsAt = new Date(Math.min(now.getTime() + 3 * 3600_000, gameDayEnd(gameDay).getTime() - 60_000));
      const card = await createCard(
        prisma,
        {
          gameDay,
          sport: "nba",
          league: "NBA",
          homeTeam: "Harbor City Gulls",
          awayTeam: "Ridgeview Pines",
          startsAt,
          playerName: "Theo Marsh",
          playerTeam: "Harbor City Gulls",
          statType: "points",
          contextLine: "Averaging 27.9 points over his last 10 games",
          stops: [
            { multiplier: 0.5, line: 18.5, fairProbability: 0.85, targetProbability: 0.85, source: "feed" },
            { multiplier: 1, line: 27.5, fairProbability: 0.5, targetProbability: 0.5, source: "feed" },
            { multiplier: 2, line: 32.5, fairProbability: 0.25, targetProbability: 0.25, source: "feed" },
            { multiplier: 3, line: 35.5, fairProbability: 0.165, targetProbability: 0.165, source: "modelled" },
            { multiplier: 4, line: 37.5, fairProbability: 0.125, targetProbability: 0.125, source: "modelled" },
            { multiplier: 5, line: 39.5, fairProbability: 0.1, targetProbability: 0.1, source: "modelled" },
          ],
          createdBy: "system",
        },
        "open",
        now,
      );
      console.log(JSON.stringify({ cardId: card.id, gameDay }));
    } else if (cmd === "make-admin") {
      await prisma.user.update({ where: { email: arg }, data: { role: "admin" } });
    } else if (cmd === "start-game") {
      await prisma.card.update({ where: { id: arg }, data: { startsAt: new Date(Date.now() - 60_000) } });
      await lockDueCards(new Date());
    } else {
      throw new Error(`unknown command ${cmd}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
