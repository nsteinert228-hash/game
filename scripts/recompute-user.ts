/**
 * Rebuild cached user scoring (points, streaks, per-pick score fields) from
 * raw pick history. Same code path as settlement and re-settlement.
 *
 *   npm run recompute-user -- <userId|email>   # one user
 *   npm run recompute-user -- --all            # every user
 *   npm run recompute-user -- --all --check    # report differences, change nothing
 */
import { prisma } from "@/lib/db";
import { recomputeUser } from "@/lib/recompute";
import { rebuildLeaderboards } from "@/lib/leaderboard";

async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const target = args.find((a) => !a.startsWith("--"));
  const users = args.includes("--all")
    ? await prisma.user.findMany()
    : target
      ? await prisma.user.findMany({ where: target.includes("@") ? { email: target } : { id: target } })
      : [];
  if (!users.length) {
    console.error("Usage: recompute-user <userId|email> | --all [--check]");
    process.exit(1);
  }
  let mismatches = 0;
  for (const u of users) {
    const before = { totalPoints: u.totalPoints, streakSteps: u.streakSteps, bestStreakSteps: u.bestStreakSteps, currentHitStreak: u.currentHitStreak, consecutiveSafePicks: u.consecutiveSafePicks };
    const run = async (tx: Parameters<typeof recomputeUser>[0]) => recomputeUser(tx, u.id);
    let after;
    if (check) {
      // Run inside a transaction and roll it back.
      after = await prisma
        .$transaction(async (tx) => {
          const r = await run(tx);
          throw Object.assign(new Error("rollback"), { result: r });
        })
        .catch((e) => (e as { result?: Awaited<ReturnType<typeof run>> }).result);
    } else {
      after = await run(prisma);
    }
    const s = after!.state;
    const same = Object.entries(before).every(([k, v]) => s[k as keyof typeof s] === v);
    if (!same) mismatches++;
    console.log(`${same ? "ok  " : "DIFF"} ${u.email}  points ${before.totalPoints} -> ${s.totalPoints}  steps ${before.streakSteps} -> ${s.streakSteps}  best ${before.bestStreakSteps} -> ${s.bestStreakSteps}`);
  }
  if (!check) await rebuildLeaderboards();
  console.log(`${users.length} users, ${mismatches} ${check ? "would change" : "changed"}`);
  await prisma.$disconnect();
  if (check && mismatches) process.exit(2);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
