/**
 * Rebuild a user's scoring from their raw pick history. User streak fields
 * and pick score fields are a cache of this; settlement and re-settlement
 * use this same code path (spec 7 and 2.7).
 */
import { rulesForCard, gameConfig, type GameConfig } from "@/config/game";
import type { Db } from "@/lib/db";
import { seasonKey } from "@/lib/gameday";
import { applyOutcome, INITIAL_STREAK_STATE, startSeason, type CardOutcome, type StreakState } from "@/lib/scoring";

export interface RecomputeResult {
  userId: string;
  state: StreakState;
  picksUpdated: number;
}

export async function recomputeUser(db: Db, userId: string, now: Date = new Date(), config: GameConfig = gameConfig): Promise<RecomputeResult> {
  const picks = await db.pick.findMany({
    where: { userId },
    include: { card: { select: { gameDay: true, configVersion: true, startsAt: true, status: true } }, cardStop: { select: { multiplier: true } } },
  });
  picks.sort((a, b) => a.card.gameDay.localeCompare(b.card.gameDay) || a.card.startsAt.getTime() - b.card.startsAt.getTime());

  // Days without a pick only matter when a missed day resets the streak.
  let missedDays: string[] = [];
  if (config.MISSED_DAY_RESETS_STREAK && picks.length > 0) {
    const settledDays = await db.card.findMany({
      where: { status: "settled", gameDay: { gte: picks[0].card.gameDay } },
      select: { gameDay: true },
    });
    const picked = new Set(picks.map((p) => p.card.gameDay));
    missedDays = settledDays.map((c) => c.gameDay).filter((d) => !picked.has(d));
  }

  type Item = { gameDay: string; pick?: (typeof picks)[number] };
  const items: Item[] = [
    ...picks.map((p) => ({ gameDay: p.card.gameDay, pick: p })),
    ...missedDays.map((d) => ({ gameDay: d })),
  ].sort((a, b) => a.gameDay.localeCompare(b.gameDay));

  let state: StreakState = { ...INITIAL_STREAK_STATE };
  /** Season the cached state belongs to (null until the first counted day). */
  let season: string | null = null;
  let picksUpdated = 0;
  for (const item of items) {
    if (item.pick?.result === "pending") continue; // not settled yet
    const itemSeason = seasonKey(item.gameDay);
    if (season !== null && itemSeason !== season) state = startSeason(state, config);
    season = itemSeason;
    if (!item.pick) {
      state = applyOutcome(state, { kind: "none" }, config).after;
      continue;
    }
    const p = item.pick;
    const multiplier = p.cardStop.multiplier;
    const outcome: CardOutcome =
      p.result === "hit" ? { kind: "hit", multiplier } : p.result === "miss" ? { kind: "miss", multiplier } : { kind: "void", multiplier };
    const rules = rulesForCard(p.card.configVersion, config);
    const scored = applyOutcome(state, outcome, rules);
    state = scored.after;
    const data = {
      tierAtPick: scored.tierAtPick,
      pointsAwarded: scored.points,
      streakStepsBefore: scored.streakStepsBefore,
      streakStepsAfter: scored.streakStepsAfter,
      configVersion: rules.CONFIG_VERSION,
    };
    const changed =
      p.tierAtPick !== data.tierAtPick ||
      p.pointsAwarded !== data.pointsAwarded ||
      p.streakStepsBefore !== data.streakStepsBefore ||
      p.streakStepsAfter !== data.streakStepsAfter ||
      p.configVersion !== data.configVersion ||
      !p.settledAt;
    if (changed) {
      await db.pick.update({ where: { id: p.id }, data: { ...data, settledAt: p.settledAt ?? now } });
      picksUpdated++;
    }
  }

  await db.user.update({
    where: { id: userId },
    data: {
      streakSteps: state.streakSteps,
      currentHitStreak: state.currentHitStreak,
      bestStreakSteps: state.bestStreakSteps,
      consecutiveSafePicks: state.consecutiveSafePicks,
      totalPoints: state.totalPoints,
      streakSeason: season,
    },
  });
  return { userId, state, picksUpdated };
}
