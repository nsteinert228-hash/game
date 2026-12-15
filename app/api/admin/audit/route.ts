import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { json, query, route } from "@/lib/api";
import { requireAdmin } from "@/lib/session";

const Q = z.object({
  actor: z.enum(["all", "system", "admin"]).default("all"),
  entityId: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
});

export const GET = route(async (req: NextRequest) => {
  await requireAdmin();
  const { actor, entityId, page } = query(req, Q);
  const admins = actor === "admin" ? (await prisma.user.findMany({ where: { role: "admin" }, select: { id: true } })).map((a) => a.id) : [];
  const where = {
    ...(actor === "system" ? { actorId: "system" } : actor === "admin" ? { actorId: { in: admins } } : {}),
    ...(entityId ? { entityId } : {}),
  };
  const [total, entries] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 50, take: 50 }),
  ]);
  const actorIds = [...new Set(entries.map((e) => e.actorId).filter((a) => a !== "system"))];
  const users = await prisma.user.findMany({ where: { id: { in: actorIds.filter((a) => /^[0-9a-f-]{36}$/i.test(a)) } }, select: { id: true, displayName: true, email: true } });
  const names = new Map(users.map((u) => [u.id, u.displayName ?? u.email]));
  return json({ total, page, entries: entries.map((e) => ({ ...e, actorName: e.actorId === "system" ? "system" : names.get(e.actorId) ?? e.actorId })) });
});
