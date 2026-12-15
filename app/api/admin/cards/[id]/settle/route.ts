import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { body, json, route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { rebuildLeaderboards } from "@/lib/leaderboard";
import { getProviders } from "@/lib/providers";
import { settleCard } from "@/lib/settlement";
import { requireAdmin } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.union([
  z.object({ action: z.literal("fetch") }),
  z.object({
    action: z.literal("settle").default("settle"),
    value: z.number().min(0).optional(),
    void: z.object({ reason: z.string().trim().min(3).max(200) }).optional(),
    dryRun: z.boolean().default(false),
  }),
]);

/** Confirm or override the final stat and settle (or void). Supports dryRun. */
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const input = await body(req, Body);
  const card = await prisma.card.findUnique({ where: { id } });
  if (!card) throw new AppError("not_found", "Card not found");

  if (input.action === "fetch") {
    if (!card.externalGameId || !card.externalPlayerId) throw new AppError("bad_request", "Manual card: enter the final stat by hand");
    const providers = getProviders();
    const [status, stat] = await Promise.all([
      providers.stats.getGameStatus(card.externalGameId),
      providers.stats.getPlayerStat(card.externalGameId, card.externalPlayerId, card.statType as never).catch((e) => ({ error: String(e) })),
    ]);
    return json({ status, stat });
  }
  if ((input.value == null) === (input.void == null)) throw new AppError("bad_request", "Give either value or void");
  const preview = await settleCard(
    id,
    input.void ? { kind: "void", reason: input.void.reason } : { kind: "value", value: input.value! },
    { actorId: admin.id, dryRun: input.dryRun, allowOpen: card.status === "open" && card.startsAt <= new Date() },
  );
  if (!input.dryRun && preview.changed) await rebuildLeaderboards();
  return json({ preview });
});
