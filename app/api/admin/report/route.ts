import { prisma } from "@/lib/db";
import { json, route } from "@/lib/api";
import { requireAdmin } from "@/lib/session";

/** Hit rate by multiplier and line source vs target probability (line-depth logging). */
export const GET = route(async () => {
  await requireAdmin();
  const rows = await prisma.$queryRaw<{ multiplier: number; source: string; n: bigint; hits: bigint; target: number | null; avgFair: number | null }[]>`
    SELECT s.multiplier, s.source::text AS source, COUNT(*) AS n, COUNT(*) FILTER (WHERE o.hit) AS hits,
           AVG(s."targetProbability") AS target, AVG(s."fairProbability") AS "avgFair"
    FROM "StopOutcome" o JOIN "CardStop" s ON s.id = o."cardStopId"
    GROUP BY s.multiplier, s.source ORDER BY s.multiplier, s.source`;
  const depth = await prisma.$queryRaw<{ sport: string; cards: bigint; avgLines: number | null; avgStops: number | null }[]>`
    SELECT c.sport::text AS sport, COUNT(*) AS cards, AVG(c."feedLineCount") AS "avgLines",
           AVG((SELECT COUNT(*) FROM "CardStop" s WHERE s."cardId" = c.id)) AS "avgStops"
    FROM "Card" c WHERE c."publishedAt" IS NOT NULL GROUP BY c.sport ORDER BY c.sport`;
  return json({
    hitRates: rows.map((r) => ({ ...r, n: Number(r.n), hits: Number(r.hits), rate: Number(r.n) ? Number(r.hits) / Number(r.n) : null })),
    lineDepth: depth.map((d) => ({ ...d, cards: Number(d.cards) })),
  });
});
