import { prisma } from "@/lib/db";
import { stopPoints } from "@/config/game";
import { tierFor } from "@/lib/scoring";
import { statLabel } from "@/lib/views";

export interface ShareData {
  pickId: string;
  displayName: string;
  gameDay: string;
  playerName: string;
  matchup: string;
  statLine: string;
  /** Points the pick is worth before the streak tier: 50, 100, 200… */
  worth: number;
  result: "pending" | "hit" | "miss" | "void";
  finalStatValue: number | null;
  points: number | null;
  tier: number;
}

/**
 * Share cards are only available once the card has locked (or settled), so a pick
 * can never be broadcast while others can still copy it.
 */
export async function loadShare(pickId: string, now = new Date()): Promise<ShareData | null> {
  if (!/^[0-9a-f-]{36}$/i.test(pickId)) return null;
  const p = await prisma.pick.findUnique({ where: { id: pickId }, include: { card: true, cardStop: true, user: true } });
  if (!p || p.user.deletedAt) return null;
  const locked = p.card.status !== "open" || p.card.startsAt <= now;
  if (!locked || p.card.status === "draft") return null;
  const steps = p.streakStepsAfter ?? p.user.streakSteps;
  return {
    pickId: p.id,
    displayName: p.user.displayName ?? "A player",
    gameDay: p.card.gameDay,
    playerName: p.card.playerName,
    matchup: `${p.card.awayTeam} @ ${p.card.homeTeam}`,
    statLine: `Over ${p.cardStop.line} ${statLabel(p.card.statType).plural}`,
    worth: stopPoints(p.cardStop.multiplier),
    result: p.result,
    finalStatValue: p.card.status === "settled" ? p.card.finalStatValue : null,
    points: p.pointsAwarded,
    tier: tierFor(steps),
  };
}
