/** Admin card operations shared by API routes (spec 3A.6). */
import { z } from "zod";
import { gameConfig, STAT_TYPES } from "@/config/game";
import { prisma } from "@/lib/db";
import { createCard, publishCard, type CardInput } from "@/lib/cards";
import { AppError } from "@/lib/errors";
import { gameDayFor, isGameDay } from "@/lib/gameday";
import { buildStops } from "@/lib/lines";
import { voidAndReplace } from "@/lib/pipeline/monitor";
import { getProviders } from "@/lib/providers";
import { SPORTS, type Sport } from "@/lib/providers/types";

const MULTS = gameConfig.STOPS.map((s) => s.multiplier) as [number, ...number[]];

export const StopSchema = z.object({
  multiplier: z.number().refine((m) => MULTS.includes(m), "unknown multiplier"),
  line: z.number().min(0.5).refine((l) => Math.abs(l - Math.floor(l) - 0.5) < 1e-9, "lines must end in .5"),
  fairProbability: z.number().min(0).max(1).nullable().optional(),
  targetProbability: z.number().min(0).max(1).nullable().optional(),
  source: z.enum(["feed", "modelled", "manual"]).default("manual"),
});

export const CardFields = z.object({
  gameDay: z.string().refine(isGameDay, "gameDay must be YYYY-MM-DD"),
  sport: z.enum(SPORTS as unknown as [Sport, ...Sport[]]),
  league: z.string().max(40).nullable().optional(),
  externalGameId: z.string().max(100).nullable().optional(),
  homeTeam: z.string().trim().min(1).max(80),
  awayTeam: z.string().trim().min(1).max(80),
  startsAt: z.coerce.date(),
  playerName: z.string().trim().min(1).max(80),
  externalPlayerId: z.string().max(100).nullable().optional(),
  playerTeam: z.string().trim().min(1).max(80),
  statType: z.enum(STAT_TYPES as unknown as [string, ...string[]]),
  contextLine: z.string().trim().max(140).nullable().optional(),
  stops: z.array(StopSchema).max(6).default([]),
});
export type CardFieldsInput = z.infer<typeof CardFields>;

export async function createManualCard(input: CardFieldsInput, actorId: string, publish: boolean, replacesCardId?: string) {
  const now = new Date();
  const card = await createCard(
    prisma,
    { ...input, createdBy: actorId, replacesCardId: replacesCardId ?? null } as CardInput,
    "draft",
    now,
  );
  return publish ? publishCard(card.id, actorId, now) : card;
}

/** Fetch odds for a card's game/player/stat and compute stops. */
export async function computeLinesFromFeed(card: { externalGameId: string | null; externalPlayerId: string | null; statType: string }) {
  if (!card.externalGameId || !card.externalPlayerId) throw new AppError("bad_request", "Card has no feed game/player ids; enter lines by hand");
  const providers = getProviders();
  const lines = await providers.odds.getPlayerPropLines(card.externalGameId, card.externalPlayerId, card.statType as never);
  if (!lines.length) throw new AppError("not_found", "The feed has no lines for this player and stat");
  const build = buildStops(lines, card.statType as never);
  return {
    stops: build.stops,
    feedLineCount: build.feedLineCount,
    oddsSnapshot: { provider: providers.odds.name, fetchedAt: new Date().toISOString(), lines, mainLine: build.mainLine, overround: build.overround, fairLines: build.fairLines, model: build.model, dropped: build.dropped },
  };
}

export async function replaceOpenCard(cardId: string, actorId: string, mode: "auto" | "manual", manual?: CardFieldsInput, reason = "replaced by admin") {
  const card = await prisma.card.findUnique({ where: { id: cardId } });
  if (!card) throw new AppError("not_found", "Card not found");
  if (card.status !== "open") throw new AppError("conflict", "Only open cards can be replaced");
  if (mode === "auto") {
    // Admins may replace beyond the automatic one-per-day limit.
    const r = await voidAndReplace(card, reason, {
      now: new Date(),
      providers: getProviders(),
      actorId,
      tryReplace: true,
      exclude: { playerIds: card.externalPlayerId ? [card.externalPlayerId] : [] },
    });
    return { voided: card.id, replacement: r.replacement };
  }
  if (!manual) throw new AppError("bad_request", "Replacement card details required");
  // Validate before voiding so a bad replacement never leaves the day without a card.
  const { stopStructureProblems } = await import("@/lib/cards");
  const problems = stopStructureProblems(manual.stops);
  if (problems.length) throw new AppError("validation_failed", `Replacement lines: ${problems.join("; ")}`);
  if (new Date(manual.startsAt) <= new Date()) throw new AppError("validation_failed", "Replacement game has already started");
  const { notifyPickersOfVoid } = await import("@/lib/notify");
  const { voidUnsettledCard } = await import("@/lib/cards");
  const { affectedUserIds } = await voidUnsettledCard(card.id, reason, actorId, new Date());
  const replacement = await createManualCard({ ...manual, gameDay: card.gameDay }, actorId, true, card.id);
  await notifyPickersOfVoid(affectedUserIds, card, replacement);
  return { voided: card.id, replacement };
}

export function assertFutureOrToday(gameDay: string) {
  if (gameDay < gameDayFor(new Date())) throw new AppError("bad_request", "That game day is in the past");
}
