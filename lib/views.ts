/** JSON views sent to the client. Never include other users' picks for an open card. */
import { gameConfig, type StatType } from "@/config/game";
import type { Db } from "@/lib/db";
import { gameDayFor, seasonKey } from "@/lib/gameday";
import { getDisplayCard, type CardWithStops } from "@/lib/cards";
import { pickDistribution, pickEligibility, type PickEligibility } from "@/lib/picks";
import { stepsToNextTier, tierFor } from "@/lib/scoring";
import type { Pick as PickRow, User } from "@prisma/client";

export type CardStatusView = "open" | "locked" | "settled" | "void";

export interface StopView {
  id: string;
  multiplier: number;
  line: number;
  hit: boolean | null;
  share: number | null;
}

export interface CardView {
  configVersion: string;
  id: string;
  gameDay: string;
  sport: string;
  league: string | null;
  homeTeam: string;
  awayTeam: string;
  startsAt: string;
  playerName: string;
  playerTeam: string;
  statType: string;
  statLabel: string;
  statShort: string;
  contextLine: string | null;
  status: CardStatusView;
  finalStatValue: number | null;
  voidReason: string | null;
  stops: StopView[];
  totalPicks: number | null;
}

export function statLabel(stat: string): { plural: string; short: string } {
  const l = gameConfig.STAT_LABELS[stat as StatType];
  return l ? { plural: l.plural, short: l.short } : { plural: stat, short: stat };
}

export async function cardView(db: Db, card: CardWithStops, now: Date): Promise<CardView> {
  const status: CardStatusView =
    card.status === "open" && now >= card.startsAt ? "locked" : card.status === "draft" ? "open" : (card.status as CardStatusView);
  const reveal = status !== "open";
  const dist = reveal ? await pickDistribution(db, card.id) : [];
  const share = new Map(dist.map((d) => [d.cardStopId, d.share]));
  const total = reveal ? dist.reduce((a, d) => a + d.count, 0) : null;
  const l = statLabel(card.statType);
  return {
    id: card.id,
    configVersion: card.configVersion,
    gameDay: card.gameDay,
    sport: card.sport,
    league: card.league,
    homeTeam: card.homeTeam,
    awayTeam: card.awayTeam,
    startsAt: card.startsAt.toISOString(),
    playerName: card.playerName,
    playerTeam: card.playerTeam,
    statType: card.statType,
    statLabel: l.plural,
    statShort: l.short,
    contextLine: card.contextLine,
    status,
    finalStatValue: card.status === "settled" ? card.finalStatValue : null,
    voidReason: card.status === "void" ? card.voidReason : null,
    stops: card.stops
      .sort((a, b) => a.multiplier - b.multiplier)
      .map((s) => ({
        id: s.id,
        multiplier: s.multiplier,
        line: s.line,
        hit: card.status === "settled" && card.finalStatValue != null ? card.finalStatValue > s.line : null,
        share: reveal ? share.get(s.id) ?? 0 : null,
      })),
    totalPicks: total,
  };
}

export async function publicCardForDay(db: Db, gameDay: string, now: Date): Promise<CardView | null> {
  const card = await getDisplayCard(db, gameDay);
  return card ? cardView(db, card, now) : null;
}

export interface MeStreakView {
  /** Season (YYYY-MM) these values are for. */
  season: string;
  streakSteps: number;
  tier: number;
  stepsToNextTier: number | null;
  currentHitStreak: number;
  bestStreakSteps: number;
  totalPoints: number;
}

/**
 * The user's streak for the season containing `gameDay`. The cached values
 * belong to `streakSeason`; if that is an earlier season, the user has not
 * played this season yet and starts from zero.
 */
export function streakView(
  user: Pick<User, "streakSteps" | "currentHitStreak" | "bestStreakSteps" | "totalPoints" | "streakSeason">,
  gameDay: string,
): MeStreakView {
  const fresh = gameConfig.STREAK_RESETS_EACH_SEASON && user.streakSeason !== seasonKey(gameDay);
  const u = fresh ? { streakSteps: 0, currentHitStreak: 0, bestStreakSteps: 0, totalPoints: 0 } : user;
  return {
    season: seasonKey(gameDay),
    streakSteps: u.streakSteps,
    tier: tierFor(u.streakSteps),
    stepsToNextTier: stepsToNextTier(u.streakSteps),
    currentHitStreak: u.currentHitStreak,
    bestStreakSteps: u.bestStreakSteps,
    totalPoints: u.totalPoints,
  };
}

export interface PickView {
  id: string;
  cardStopId: string;
  submittedAt: string;
  result: PickRow["result"];
  pointsAwarded: number | null;
  tierAtPick: number | null;
  streakStepsAfter: number | null;
}

export function pickView(p: PickRow | null): PickView | null {
  if (!p) return null;
  return {
    id: p.id,
    cardStopId: p.cardStopId,
    submittedAt: p.submittedAt.toISOString(),
    result: p.result,
    pointsAwarded: p.pointsAwarded,
    tierAtPick: p.tierAtPick,
    streakStepsAfter: p.streakStepsAfter,
  };
}

export interface MyCardState {
  rankOnHit?: number;
  pick: PickView | null;
  /** The player chose to sit this card out. */
  satOut: boolean;
  eligibility: PickEligibility;
  streak: MeStreakView;
  profileComplete: boolean;
}

export async function myCardState(db: Db, user: User, card: { id: string; gameDay: string } | null): Promise<MyCardState> {
  const key = card ? { userId_cardId: { userId: user.id, cardId: card.id } } : null;
  const pick = key ? await db.pick.findUnique({ where: key }) : null;
  const satOut = key && !pick ? Boolean(await db.abstention.findUnique({ where: key })) : false;
  const eligibility = card
    ? await pickEligibility(db, user.id, card.gameDay)
    : { safeStopDisabled: false, consecutiveSafePicks: 0, reason: null };
  return {
    pick: pickView(pick),
    satOut,
    eligibility,
    streak: streakView(user, card?.gameDay ?? gameDayFor(new Date())),
    profileComplete: Boolean(user.displayName && user.dateOfBirth && user.region && user.ageConfirmedAt),
  };
}
