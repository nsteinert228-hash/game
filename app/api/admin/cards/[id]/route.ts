import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { body, json, route } from "@/lib/api";
import { CardFields, replaceOpenCard } from "@/lib/admin";
import { editContextLine, publishCard, updateDraftCard, voidUnsettledCard } from "@/lib/cards";
import { AppError } from "@/lib/errors";
import { notifyPickersOfVoid } from "@/lib/notify";
import { raiseAlert } from "@/lib/alerts";
import { requireAdmin } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: NextRequest, ctx: Ctx) => {
  await requireAdmin();
  const { id } = await ctx.params;
  const card = await prisma.card.findUnique({
    where: { id },
    include: { stops: { orderBy: { multiplier: "asc" }, include: { outcome: true } }, _count: { select: { picks: true } } },
  });
  if (!card) throw new AppError("not_found", "Card not found");
  const audit = await prisma.auditLog.findMany({ where: { entityType: "card", entityId: id }, orderBy: { createdAt: "desc" } });
  return json({ card, audit });
});

const Patch = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), fields: CardFields.partial() }),
  z.object({ action: z.literal("publish") }),
  z.object({ action: z.literal("edit_context"), contextLine: z.string().trim().max(140) }),
  z.object({ action: z.literal("void"), reason: z.string().trim().min(3).max(200) }),
  z.object({ action: z.literal("replace"), mode: z.enum(["auto", "manual"]), card: CardFields.optional(), reason: z.string().max(200).optional() }),
]);

export const PATCH = route(async (req: NextRequest, ctx: Ctx) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const input = await body(req, Patch);
  switch (input.action) {
    case "edit":
      return json({ card: await updateDraftCard(id, input.fields as never, admin.id) });
    case "publish":
      return json({ card: await publishCard(id, admin.id, new Date()) });
    case "edit_context":
      return json({ card: await editContextLine(id, input.contextLine, admin.id) });
    case "void": {
      const before = await prisma.card.findUnique({ where: { id } });
      if (!before) throw new AppError("not_found", "Card not found");
      const { card, affectedUserIds } = await voidUnsettledCard(id, input.reason, admin.id, new Date());
      if (before.status === "open") await notifyPickersOfVoid(affectedUserIds, before, null);
      await raiseAlert("card_voided", `card_voided:${id}`, `Card ${before.gameDay} (${before.playerName}) voided by an admin: ${input.reason}`);
      return json({ card, picksVoided: affectedUserIds.length });
    }
    case "replace":
      return json(await replaceOpenCard(id, admin.id, input.mode, input.card, input.reason));
  }
});
