import type { StatType } from "@/config/game";
import type { PastGame, StatsProvider } from "@/lib/providers/types";

export interface CardContext {
  cardId: string;
  games: PastGame[];
  portrait?: import("./teams").Portrait | null;
  live: { value: number; period?: number; clock?: string; final: boolean; checkedAt: string } | null;
}

export async function liveReading(stats: StatsProvider, game: string, player: string, stat: StatType): Promise<CardContext["live"]> {
  const status = await stats.getGameStatus(game);
  if (status.status !== "in_progress" && status.status !== "final") return null;
  const { value, participated } = await stats.getPlayerStat(game, player, stat);
  if (!participated || value == null || !Number.isFinite(value) || value < 0) return null;
  return { value, period: status.period, clock: status.clock, final: status.status === "final", checkedAt: new Date().toISOString() };
}

// Regulation pace only. Wait a full quarter and never extrapolate overtime or an unknown clock.
export function regulationPace(live: CardContext["live"]): number | null {
  if (!live || live.final || !live.period || live.period < 1 || live.period > 4) return null;
  const match = /^(\d{1,2}):([0-5]\d)(?:\.\d+)?$/.exec(live.clock ?? "");
  if (!match) return null;
  const remaining = Number(match[1])*60 + Number(match[2]);
  const elapsed = live.period * 720 - remaining;
  return remaining > 720 || elapsed < 720 ? null : Math.round(live.value * 2880 / elapsed);
}
