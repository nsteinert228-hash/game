import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { body, json, query, route } from "@/lib/api";
import { CardFields, createManualCard } from "@/lib/admin";
import { requireAdmin } from "@/lib/session";

const Q = z.object({ from: z.string().optional(), to: z.string().optional(), page: z.coerce.number().int().min(1).default(1) });

export const GET = route(async (req: NextRequest) => {
  await requireAdmin();
  const { from, to, page } = query(req, Q);
  const where = { gameDay: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } };
  const [total, cards] = await Promise.all([
    prisma.card.count({ where }),
    prisma.card.findMany({
      where,
      orderBy: [{ gameDay: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * 50,
      take: 50,
      include: { stops: { orderBy: { multiplier: "asc" } }, _count: { select: { picks: true } } },
    }),
  ]);
  return json({ total, page, cards });
});

const Create = CardFields.extend({ publish: z.boolean().default(false) });

export const POST = route(async (req: NextRequest) => {
  const admin = await requireAdmin();
  const { publish, ...input } = await body(req, Create);
  const card = await createManualCard(input, admin.id, publish);
  return json({ card }, { status: 201 });
});
