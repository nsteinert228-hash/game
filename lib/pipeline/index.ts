/** Job entry points used by the cron routes, scripts and tests. */
import { lockDueCards } from "@/lib/cards";
import { prisma } from "@/lib/db";
import { rebuildLeaderboards } from "@/lib/leaderboard";
import { runJob, type JobContext, type JobName, type JobResult } from "./jobs";
import { checkNoCardAlert, generateCard } from "./generate";
import { monitorOpenCards } from "./monitor";
import { settleLockedCards } from "./settle";
import { sendReminders } from "./reminders";

export async function runLockCards(ctx: JobContext): Promise<JobResult> {
  return runJob("lock-cards", ctx, async () => ({ details: { locked: await lockDueCards(ctx.now) } }));
}

export async function runGenerateCard(ctx: JobContext): Promise<JobResult> {
  return runJob("generate-card", ctx, async () => {
    const r = await generateCard({ now: ctx.now, providers: ctx.providers });
    await checkNoCardAlert(ctx.now);
    const skipped = r.status === "exists" || r.status === "too_early";
    return {
      outcome: skipped ? "skipped" : "success",
      details: { status: r.status, cardId: r.card?.id ?? null, cutoff: r.cutoff ?? null, trace: skipped ? undefined : r.trace },
    };
  });
}

export async function runMonitorCard(ctx: JobContext): Promise<JobResult> {
  return runJob("monitor-card", ctx, async () => {
    const open = await prisma.card.count({ where: { status: "open" } });
    if (!open) return { outcome: "skipped", details: { reason: "no open card" } };
    return { details: { actions: await monitorOpenCards(ctx.now, ctx.providers) } };
  });
}

export async function runRebuildLeaderboards(ctx: JobContext): Promise<JobResult> {
  return runJob("rebuild-leaderboards", ctx, async () => ({ details: { entries: await rebuildLeaderboards() } }));
}

export async function runSettleCards(ctx: JobContext): Promise<JobResult> {
  const r = await runJob("settle-cards", ctx, async () => {
    const actions = await settleLockedCards(ctx.now, ctx.providers);
    return { details: { actions } };
  });
  const actions = (r.details as { actions?: { action: string }[] } | undefined)?.actions ?? [];
  if (actions.some((a) => a.action === "settled" || a.action === "voided")) await runRebuildLeaderboards(ctx);
  return r;
}

export async function runSendReminders(ctx: JobContext): Promise<JobResult> {
  return runJob("send-reminders", ctx, async () => ({ details: await sendReminders(ctx.now) }));
}

export const JOBS: Record<JobName, (ctx: JobContext) => Promise<JobResult>> = {
  "lock-cards": runLockCards,
  "generate-card": runGenerateCard,
  "monitor-card": runMonitorCard,
  "settle-cards": runSettleCards,
  "send-reminders": runSendReminders,
  "rebuild-leaderboards": runRebuildLeaderboards,
};
