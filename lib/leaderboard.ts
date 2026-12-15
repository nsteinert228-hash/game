/**
 * Leaderboards (spec 4.3, 7). LeaderboardEntry rows are rebuilt from picks
 * and are never the source of truth.
 */
import { prisma } from "@/lib/db";
import { seasonKey } from "@/lib/gameday";
import { tierFor } from "@/lib/scoring";
import type { LeaderboardPeriod } from "@prisma/client";

/**
 * The only leaderboard is the season: a calendar month. Each month is a new
 * competition, so there are no weekly or all-time boards.
 */
export const PERIODS: LeaderboardPeriod[] = ["season"];

export { seasonKey };

export function periodKeyFor(_period: LeaderboardPeriod, gameDay: string): string {
  return seasonKey(gameDay);
}

/** Rebuild every leaderboard aggregate from settled picks. */
export async function rebuildLeaderboards(): Promise<number> {
  const picks = await prisma.pick.findMany({
    where: { result: { in: ["hit", "miss"] }, card: { status: "settled" } },
    select: { userId: true, result: true, pointsAwarded: true, card: { select: { gameDay: true } } },
  });
  const agg = new Map<string, { userId: string; period: LeaderboardPeriod; periodKey: string; points: number; hits: number; picks: number }>();
  for (const p of picks) {
    for (const period of PERIODS) {
      const periodKey = periodKeyFor(period, p.card.gameDay);
      const k = `${p.userId}|${period}|${periodKey}`;
      const e = agg.get(k) ?? { userId: p.userId, period, periodKey, points: 0, hits: 0, picks: 0 };
      e.points += p.pointsAwarded ?? 0;
      e.hits += p.result === "hit" ? 1 : 0;
      e.picks += 1;
      agg.set(k, e);
    }
  }
  await prisma.$transaction(
    async (tx) => {
      await tx.leaderboardEntry.deleteMany({});
      const rows = [...agg.values()];
      for (let i = 0; i < rows.length; i += 1000) await tx.leaderboardEntry.createMany({ data: rows.slice(i, i + 1000) });
    },
    { timeout: 120000 },
  );
  return agg.size;
}

export interface LeaderboardRow {
  rank: number;
  userId: string;
  displayName: string;
  points: number;
  /** Current streak tier; null for finished seasons. */
  tier: number | null;
  hits: number;
  picks: number;
}

export interface LeaderboardPage {
  period: LeaderboardPeriod;
  /** Season shown (YYYY-MM). */
  periodKey: string;
  /** True when this is the season in progress. */
  current: boolean;
  page: number;
  pageSize: number;
  total: number;
  rows: LeaderboardRow[];
  me: LeaderboardRow | null;
}

export const PAGE_SIZE = 50;

export async function queryLeaderboard(opts: {
  period?: LeaderboardPeriod;
  /** Today's game day; the season shown defaults to the one containing it. */
  gameDay: string;
  /** A past season to show (YYYY-MM). */
  season?: string | null;
  page: number;
  leagueId?: string | null;
  viewerId?: string | null;
}): Promise<LeaderboardPage> {
  const period: LeaderboardPeriod = "season";
  const currentSeason = seasonKey(opts.gameDay);
  const periodKey = opts.season ?? currentSeason;
  const current = periodKey === currentSeason;
  const page = Math.max(1, opts.page);
  const offset = (page - 1) * PAGE_SIZE;
  const league = opts.leagueId ?? null;

  // Only verified, non-deleted users appear on leaderboards.
  const ranked = await prisma.$queryRaw<
    { rank: bigint; userId: string; displayName: string; points: number; hits: number; picks: number; streakSteps: number; total: bigint }[]
  >`
    WITH base AS (
      SELECT e."userId", u."displayName", e.points, e.hits, e.picks, CASE WHEN u."streakSeason" = ${periodKey} THEN u."streakSteps" ELSE 0 END AS "streakSteps"
      FROM "LeaderboardEntry" e
      JOIN "User" u ON u.id = e."userId"
      WHERE e.period = ${period}::"LeaderboardPeriod" AND e."periodKey" = ${periodKey}
        AND u."deletedAt" IS NULL AND u."emailVerified" IS NOT NULL AND u."displayName" IS NOT NULL
        AND (${league}::uuid IS NULL OR EXISTS (
          SELECT 1 FROM "LeagueMember" m WHERE m."leagueId" = ${league}::uuid AND m."userId" = e."userId"))
    ), r AS (
      SELECT *, RANK() OVER (ORDER BY points DESC) AS rank, COUNT(*) OVER () AS total FROM base
    )
    SELECT * FROM r ORDER BY rank, "displayName"
    LIMIT ${PAGE_SIZE} OFFSET ${offset}`;

  const toRow = (r: (typeof ranked)[number]): LeaderboardRow => ({
    rank: Number(r.rank),
    userId: r.userId,
    displayName: r.displayName,
    points: r.points,
    tier: current ? tierFor(r.streakSteps) : null,
    hits: r.hits,
    picks: r.picks,
  });
  const rows = ranked.map(toRow);
  let total = ranked.length ? Number(ranked[0].total) : 0;

  let me: LeaderboardRow | null = null;
  if (opts.viewerId && !rows.some((r) => r.userId === opts.viewerId)) {
    const mine = await prisma.$queryRaw<typeof ranked>`
      WITH base AS (
        SELECT e."userId", u."displayName", e.points, e.hits, e.picks, CASE WHEN u."streakSeason" = ${periodKey} THEN u."streakSteps" ELSE 0 END AS "streakSteps"
        FROM "LeaderboardEntry" e JOIN "User" u ON u.id = e."userId"
        WHERE e.period = ${period}::"LeaderboardPeriod" AND e."periodKey" = ${periodKey}
          AND u."deletedAt" IS NULL AND u."emailVerified" IS NOT NULL AND u."displayName" IS NOT NULL
          AND (${league}::uuid IS NULL OR EXISTS (
            SELECT 1 FROM "LeagueMember" m WHERE m."leagueId" = ${league}::uuid AND m."userId" = e."userId"))
      ), r AS (SELECT *, RANK() OVER (ORDER BY points DESC) AS rank, COUNT(*) OVER () AS total FROM base)
      SELECT * FROM r WHERE "userId" = ${opts.viewerId}::uuid`;
    if (mine[0]) {
      me = toRow(mine[0]);
      total = Number(mine[0].total);
    }
  } else if (opts.viewerId) {
    me = rows.find((r) => r.userId === opts.viewerId) ?? null;
  }
  if (!ranked.length && !me) {
    const count = await prisma.leaderboardEntry.count({ where: { period, periodKey } });
    total = league ? 0 : Math.min(count, total);
  }
  return { period, periodKey, current, page, pageSize: PAGE_SIZE, total, rows, me };
}

/** Seasons that have a leaderboard, newest first. */
export async function listSeasons(limit = 24): Promise<string[]> {
  const rows = await prisma.leaderboardEntry.findMany({
    where: { period: "season" },
    distinct: ["periodKey"],
    select: { periodKey: true },
    orderBy: { periodKey: "desc" },
    take: limit,
  });
  return rows.map((r) => r.periodKey);
}
