import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { body, json, route } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { gameDayFor, isGameDay } from "@/lib/gameday";
import { JOBS } from "@/lib/pipeline";
import { JOB_NAMES, pauseState } from "@/lib/pipeline/jobs";
import { getProviders } from "@/lib/providers";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  await requireAdmin();
  const gameDay = gameDayFor(new Date());
  const [cards, lastRuns, pauses, alerts, health, lastGenerate, pins] = await Promise.all([
    prisma.card.findMany({ where: { gameDay }, include: { stops: { orderBy: { multiplier: "asc" } } }, orderBy: { createdAt: "asc" } }),
    Promise.all(JOB_NAMES.map((job) => prisma.jobRun.findFirst({ where: { job }, orderBy: { startedAt: "desc" } }))),
    prisma.automationPause.findMany({ orderBy: { scope: "asc" } }),
    prisma.alert.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.providerHealth.findMany(),
    prisma.jobRun.findFirst({ where: { job: "generate-card", outcome: { in: ["success", "failed"] } }, orderBy: { startedAt: "desc" } }),
    prisma.cardPin.findMany({ where: { gameDay: { gte: gameDay } }, orderBy: { gameDay: "asc" } }),
  ]);
  const live = cards.find((c) => c.status !== "void") ?? null;
  return json({
    gameDay,
    pause: await pauseState(gameDay),
    pauses,
    cards,
    trace: live?.selectionTrace ?? (lastGenerate?.details as { trace?: unknown } | null)?.trace ?? null,
    jobs: JOB_NAMES.map((job, i) => ({ job, lastRun: lastRuns[i] })),
    alerts,
    providerHealth: health,
    pins,
  });
});

const Patch = z.union([
  z.object({ pause: z.object({ scope: z.string(), paused: z.boolean(), reason: z.string().max(200).optional() }) }),
  z.object({ run: z.enum(JOB_NAMES) }),
]);

export const PATCH = route(async (req: NextRequest) => {
  const admin = await requireAdmin();
  const input = await body(req, Patch);
  if ("pause" in input) {
    const { scope, paused, reason } = input.pause;
    if (scope !== "global" && !isGameDay(scope)) throw new AppError("bad_request", "scope must be 'global' or a game day");
    if (paused) {
      await prisma.automationPause.upsert({ where: { scope }, create: { scope, reason, createdBy: admin.id }, update: { reason } });
    } else {
      await prisma.automationPause.deleteMany({ where: { scope } });
    }
    await writeAudit(prisma, { actorId: admin.id, action: paused ? "automation.pause" : "automation.resume", entityType: "automation", entityId: scope, after: { reason } });
    return json({ ok: true, pause: await pauseState(gameDayFor(new Date())) });
  }
  await writeAudit(prisma, { actorId: admin.id, action: "job.run_manual", entityType: "job", entityId: input.run });
  const result = await JOBS[input.run]({ now: new Date(), providers: getProviders() });
  return json({ result });
});
