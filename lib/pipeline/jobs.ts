/**
 * Job runner (spec 6.2): every job is idempotent, holds a lease lock so two
 * runs cannot overlap, checks the pause flag and records a JobRun.
 */
import crypto from "node:crypto";
import { pipelineConfig } from "@/config/pipeline";
import { prisma, Prisma } from "@/lib/db";
import { raiseAlert } from "@/lib/alerts";
import { gameDayFor } from "@/lib/gameday";
import { captureError, log } from "@/lib/log";
import type { Providers } from "@/lib/providers/types";
import type { JobOutcome } from "@prisma/client";

export const JOB_NAMES = [
  "lock-cards",
  "generate-card",
  "monitor-card",
  "settle-cards",
  "send-reminders",
  "rebuild-leaderboards",
] as const;
export type JobName = (typeof JOB_NAMES)[number];

export interface JobContext {
  now: Date;
  providers: Providers;
}

export interface JobResult {
  job: JobName;
  outcome: JobOutcome;
  details?: unknown;
  error?: string;
}

/** Is automation paused globally or for this game day? */
export async function pauseState(gameDay: string): Promise<{ paused: boolean; scope?: string; reason?: string | null }> {
  if (!pipelineConfig.AUTOMATION_ENABLED) return { paused: true, scope: "config", reason: "AUTOMATION_ENABLED is false" };
  const p = await prisma.automationPause.findFirst({ where: { scope: { in: ["global", gameDay] } }, orderBy: { scope: "asc" } });
  return p ? { paused: true, scope: p.scope, reason: p.reason } : { paused: false };
}

async function acquireLock(job: string, holder: string): Promise<boolean> {
  // Lease timestamps use the wall clock so a test clock cannot strand a lock.
  const wall = new Date();
  const wallUntil = new Date(wall.getTime() + pipelineConfig.JOB_LOCK_SECONDS * 1000);
  try {
    await prisma.jobLock.create({ data: { job, lockedUntil: wallUntil, holder } });
    return true;
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
  }
  const res = await prisma.jobLock.updateMany({ where: { job, lockedUntil: { lt: wall } }, data: { lockedUntil: wallUntil, holder } });
  return res.count === 1;
}

async function releaseLock(job: string, holder: string): Promise<void> {
  await prisma.jobLock.deleteMany({ where: { job, holder } });
}

export async function runJob(
  job: JobName,
  ctx: JobContext,
  fn: (ctx: JobContext) => Promise<{ outcome?: JobOutcome; details?: unknown }>,
  opts: { ignorePause?: boolean } = {},
): Promise<JobResult> {
  const gameDay = gameDayFor(ctx.now);
  if (!opts.ignorePause) {
    const pause = await pauseState(gameDay);
    if (pause.paused) {
      await prisma.jobRun.create({
        data: { job, startedAt: ctx.now, finishedAt: ctx.now, outcome: "skipped", details: { reason: "paused", ...pause } },
      });
      return { job, outcome: "skipped", details: { reason: "paused", ...pause } };
    }
  }

  const holder = crypto.randomUUID();
  if (!(await acquireLock(job, holder))) {
    log("info", "job_locked", { job });
    return { job, outcome: "skipped", details: { reason: "another run holds the lock" } };
  }

  const run = await prisma.jobRun.create({ data: { job, startedAt: ctx.now, outcome: "running" } });
  const t0 = Date.now();
  try {
    const r = await fn(ctx);
    const outcome = r.outcome ?? "success";
    const details = r.details === undefined ? Prisma.JsonNull : (JSON.parse(JSON.stringify(r.details)) as Prisma.InputJsonValue);
    await prisma.jobRun.update({
      where: { id: run.id },
      data: { outcome, details, finishedAt: new Date(ctx.now.getTime() + (Date.now() - t0)) },
    });
    log("info", "job_run", { job, outcome, ms: Date.now() - t0 });
    return { job, outcome, details: r.details };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.jobRun.update({
      where: { id: run.id },
      data: { outcome: "failed", error: message.slice(0, 4000), finishedAt: new Date(ctx.now.getTime() + (Date.now() - t0)) },
    });
    await captureError(err, { job });
    await alertOnRepeatedFailure(job);
    return { job, outcome: "failed", error: message };
  } finally {
    await releaseLock(job, holder);
    await checkProviderHealth(ctx.now).catch(() => {});
  }
}

async function alertOnRepeatedFailure(job: JobName): Promise<void> {
  const n = pipelineConfig.JOB_FAILURES_BEFORE_ALERT;
  const recent = await prisma.jobRun.findMany({
    where: { job, outcome: { in: ["success", "failed"] } },
    orderBy: { startedAt: "desc" },
    take: n,
  });
  if (recent.length === n && recent.every((r) => r.outcome === "failed")) {
    const lastSuccess = await prisma.jobRun.findFirst({ where: { job, outcome: "success" }, orderBy: { startedAt: "desc" } });
    await raiseAlert(
      "job_failing",
      `job_failing:${job}:${lastSuccess?.id ?? "never"}`,
      `Job ${job} has failed ${n} times in a row. Last error: ${recent[0].error ?? "unknown"}`,
    );
  }
}

export async function checkProviderHealth(now: Date): Promise<void> {
  const threshold = new Date(now.getTime() - pipelineConfig.PROVIDER_ERROR_ALERT_MINUTES * 60000);
  const down = await prisma.providerHealth.findMany({ where: { firstErrorAt: { lte: threshold } } });
  for (const p of down) {
    await raiseAlert(
      "provider_down",
      `provider_down:${p.provider}:${p.firstErrorAt!.toISOString()}`,
      `Provider ${p.provider} has returned errors since ${p.firstErrorAt!.toISOString()}. Last error: ${p.lastError}`,
    );
  }
}
