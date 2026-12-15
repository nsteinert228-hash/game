/**
 * Local development seed: an admin user and a card for today.
 *   ADMIN_EMAIL=you@example.com npm run db:seed
 * With DATA_PROVIDER=fixture and fixtures/dev generated for today, the card
 * comes from the real generator; otherwise a manual card is created.
 */
import { prisma } from "@/lib/db";
import { createCard, getLiveCard } from "@/lib/cards";
import { etTimeOnGameDay, gameDayFor } from "@/lib/gameday";
import { generateCard } from "@/lib/pipeline/generate";
import { getProviders } from "@/lib/providers";

async function main() {
  const email = (process.env.ADMIN_EMAIL ?? "admin@example.com").toLowerCase();
  await prisma.user.upsert({
    where: { email },
    create: { email, role: "admin", displayName: "admin_" + Math.floor(Math.random() * 1000), dateOfBirth: new Date("1985-01-01"), region: "NY", ageConfirmedAt: new Date(), emailVerified: new Date() },
    update: { role: "admin" },
  });
  console.log(`Admin: ${email}`);

  const now = new Date();
  const gameDay = gameDayFor(now);
  if (await getLiveCard(prisma, gameDay)) return console.log(`Card for ${gameDay} already exists`);

  // Never invent a card outside fixture mode: a demo card in production would be a real, playable card.
  if ((process.env.DATA_PROVIDER ?? "fixture") !== "fixture") {
    return console.log("Not in fixture mode: no card created. The pipeline (or the admin console) makes real cards.");
  }
  try {
    const r = await generateCard({ now, providers: getProviders(), force: true });
    if (r.status === "published") return console.log(`Generated card for ${gameDay}: ${r.card!.playerName} ${r.card!.statType}`);
    console.log(`Generator: ${r.status}; creating a manual card instead`);
  } catch (e) {
    console.log(`Generator unavailable (${(e as Error).message}); creating a manual card`);
  }
  let startsAt = etTimeOnGameDay(gameDay, 19, 30);
  if (startsAt.getTime() - now.getTime() < 30 * 60000) startsAt = new Date(now.getTime() + 3 * 3600000);
  const card = await createCard(
    prisma,
    {
      gameDay,
      sport: "nba",
      league: "NBA",
      homeTeam: "Harbor City Comets",
      awayTeam: "Pine Valley Foxes",
      startsAt,
      playerName: "Jalen Hartwell",
      playerTeam: "Harbor City Comets",
      statType: "points",
      contextLine: "Averaging 27.4 points over his last 10 games",
      stops: [
        { multiplier: 0.5, line: 19.5, fairProbability: 0.85, source: "manual" },
        { multiplier: 1, line: 27.5, fairProbability: 0.5, source: "manual" },
        { multiplier: 2, line: 32.5, fairProbability: 0.26, source: "manual" },
        { multiplier: 3, line: 34.5, fairProbability: 0.17, source: "manual" },
        { multiplier: 4, line: 36.5, fairProbability: 0.12, source: "manual" },
        { multiplier: 5, line: 37.5, fairProbability: 0.1, source: "manual" },
      ],
      createdBy: "system",
    },
    "open",
    now,
  );
  console.log(`Manual card ${card.id} for ${gameDay}, locks ${startsAt.toISOString()}`);
}
main().then(() => prisma.$disconnect());
