/**
 * Backtest the card generator over recorded fixture days (spec 12) and print
 * the chosen card for each day so the selection logic can be reviewed by eye.
 *
 *   npm run backtest -- [--dir fixtures/backtest] [--days 40]
 *
 * Uses BACKTEST_DATABASE_URL (default: the local dailypick_backtest database)
 * and wipes its cards and picks first.
 */
const args = process.argv.slice(2);
const arg = (n: string, d: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : d;
};
process.env.DATABASE_URL = process.env.BACKTEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/dailypick_backtest";
process.env.EMAIL_TRANSPORT = "memory";
(process.env as Record<string, string>).NODE_ENV = "test"; // quiet logs

async function main() {
  const { execSync } = await import("node:child_process");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { prisma } = await import("@/lib/db");
  const { FixtureProvider, FixtureStore } = await import("@/lib/providers/fixture");
  const { generateCard } = await import("@/lib/pipeline/generate");
  const { etTimeOnGameDay } = await import("@/lib/gameday");
  const { settleCard } = await import("@/lib/settlement");
  const { gameConfig } = await import("@/config/game");

  const dir = arg("dir", "fixtures/backtest");
  const limit = Number(arg("days", "1000"));
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: process.env });
  await prisma.$executeRawUnsafe(`TRUNCATE "Card", "CardStop", "Pick", "StopOutcome", "CardPin", "Alert", "JobRun" CASCADE`);

  const days = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort().slice(0, limit).map((f) => path.basename(f, ".json"));
  const store = FixtureStore.fromDirectory(dir);
  let now = new Date();
  const provider = new FixtureProvider({ store, now: () => now });
  const providers = { odds: provider, stats: provider };

  const rows: string[] = [];
  const bySport: Record<string, number> = {};
  const byTier: Record<string, number> = {};
  const stopCounts: number[] = [];
  let modelled = 0;
  let stopsTotal = 0;
  let noCard = 0;
  const hitByMult = new Map<number, { hits: number; n: number; target: number }>();

  for (const day of days) {
    let result: Awaited<ReturnType<typeof generateCard>> | null = null;
    // Retry every 30 minutes from 06:00 ET like the cron job.
    for (let t = etTimeOnGameDay(day, 6); t < etTimeOnGameDay(day, 23); t = new Date(t.getTime() + 30 * 60000)) {
      now = t;
      result = await generateCard({ now, providers });
      if (result.status !== "not_found_yet") break;
    }
    if (!result || result.status !== "published" || !result.card) {
      noCard++;
      rows.push(`${day}  NO CARD (${result?.status ?? "?"})`);
      continue;
    }
    const c = result.card;
    bySport[c.sport] = (bySport[c.sport] ?? 0) + 1;
    byTier[result.trace.tier] = (byTier[result.trace.tier] ?? 0) + 1;
    stopCounts.push(c.stops.length);
    stopsTotal += c.stops.length;
    modelled += c.stops.filter((s) => s.source === "modelled").length;
    const chosen = result.trace.candidates.find((x) => x.gameId === c.externalGameId);
    const stops = c.stops.map((s) => `${s.multiplier}x@${s.line}${s.source === "modelled" ? "*" : ""}`).join(" ");
    const startEt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(c.startsAt);
    rows.push(
      `${day}  ${c.sport.toUpperCase().padEnd(6)} ${startEt.padStart(8)}  ${`${c.awayTeam} @ ${c.homeTeam}`.padEnd(42)} ${c.playerName.padEnd(20)} ${gameConfig.STAT_LABELS[c.statType as keyof typeof gameConfig.STAT_LABELS].short.padEnd(8)} score=${chosen?.score.total.toFixed(2) ?? "-"} cands=${result.trace.candidates.length} | ${stops}`,
    );

    // Settle from the fixture's final stat so history (rotation) and hit rates are realistic.
    now = new Date(c.startsAt.getTime() + 8 * 3600000);
    await prisma.card.update({ where: { id: c.id }, data: { status: "locked" } });
    const stat = await provider.getPlayerStat(c.externalGameId!, c.externalPlayerId!, c.statType as never).catch(() => null);
    if (stat?.participated && stat.value != null) {
      await settleCard(c.id, { kind: "value", value: stat.value }, { actorId: "system", now });
      for (const s of c.stops) {
        const e = hitByMult.get(s.multiplier) ?? { hits: 0, n: 0, target: s.targetProbability ?? 0 };
        e.n++;
        if (stat.value > s.line) e.hits++;
        hitByMult.set(s.multiplier, e);
      }
    } else {
      await settleCard(c.id, { kind: "void", reason: "player did not play" }, { actorId: "system", now });
    }
  }

  console.log(`Backtest over ${days.length} days from ${dir}  (* = modelled stop)\n`);
  for (const r of rows) console.log(r);
  console.log(`\nCards: ${days.length - noCard}/${days.length}   no-card days: ${noCard}`);
  console.log(`By sport: ${JSON.stringify(bySport)}   by tier: ${JSON.stringify(byTier)}`);
  console.log(`Mean stops: ${(stopsTotal / Math.max(1, stopCounts.length)).toFixed(2)}   modelled stops: ${((modelled / Math.max(1, stopsTotal)) * 100).toFixed(1)}%`);
  console.log("Hit rate by multiplier (fixture results):");
  for (const [m, e] of [...hitByMult.entries()].sort((a, b) => a[0] - b[0]))
    console.log(`  ${String(m).padStart(3)}x  ${(e.hits / e.n * 100).toFixed(1).padStart(5)}% of ${e.n}   target ${(e.target * 100).toFixed(1)}%`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
