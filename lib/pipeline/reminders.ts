/**
 * send-reminders (spec 5): pick reminders before lock and next-morning
 * result emails, for users who opted in. Each is sent at most once.
 */
import { gameConfig, stopPoints } from "@/config/game";
import { pipelineConfig as P } from "@/config/pipeline";
import { prisma } from "@/lib/db";
import { appUrl, sendEmail } from "@/lib/email";
import { addDays, etHourOf, gameDayFor } from "@/lib/gameday";
import { claimNotification, parsePrefs } from "@/lib/notify";
import { tierFor } from "@/lib/scoring";

export async function sendReminders(now: Date): Promise<{ reminders: number; results: number }> {
  let reminders = 0;
  let results = 0;
  const label = (s: string) => gameConfig.STAT_LABELS[s as keyof typeof gameConfig.STAT_LABELS]?.plural ?? s;

  // Pick reminders: open card locking within the reminder window.
  const windowEnd = new Date(now.getTime() + P.REMINDER_HOURS_BEFORE_LOCK * 3600000);
  const open = await prisma.card.findMany({ where: { status: "open", startsAt: { gt: now, lte: windowEnd } } });
  for (const card of open) {
    const users = await prisma.user.findMany({
      // No reminder for players who already picked or chose to sit this card out.
      where: {
        deletedAt: null,
        emailVerified: { not: null },
        displayName: { not: null },
        picks: { none: { cardId: card.id } },
        abstentions: { none: { cardId: card.id } },
      },
      select: { id: true, email: true, notificationPrefs: true },
    });
    for (const u of users) {
      if (!parsePrefs(u.notificationPrefs).reminderEmail) continue;
      if (!(await claimNotification(u.id, "reminder", card.id))) continue;
      await sendEmail({
        to: u.email,
        subject: `Pick before lock: ${card.playerName}, ${label(card.statType)}`,
        text: `Today's card locks soon. ${card.playerName} (${card.playerTeam}), ${label(card.statType)}. Make your pick: ${appUrl("/")}`,
      });
      reminders++;
    }
  }

  // Result emails: the morning after, for yesterday's settled card.
  if (etHourOf(now) >= P.RESULT_EMAIL_HOUR_ET) {
    const yesterday = addDays(gameDayFor(now), -1);
    const cards = await prisma.card.findMany({ where: { gameDay: yesterday, status: { in: ["settled", "void"] }, publishedAt: { not: null } } });
    for (const card of cards) {
      const picks = await prisma.pick.findMany({
        where: { cardId: card.id, user: { deletedAt: null } },
        include: { user: true, cardStop: true },
      });
      for (const p of picks) {
        if (!parsePrefs(p.user.notificationPrefs).resultEmail) continue;
        if (!(await claimNotification(p.userId, "result", card.id))) continue;
        const line = `Over ${p.cardStop.line} ${label(card.statType)} for ${stopPoints(p.cardStop.multiplier)}`;
        const text =
          p.result === "void"
            ? `Yesterday's card was voided (${card.voidReason ?? "void"}). Your streak is unchanged.`
            : `${card.playerName} finished with ${card.finalStatValue} ${label(card.statType)}. Your pick (${line}) was a ${p.result}. ${
                p.result === "hit" ? `+${p.pointsAwarded} points. ` : ""
              }Streak tier now ${tierFor(p.user.streakSteps)}x. ${appUrl("/history")}`;
        await sendEmail({ to: p.user.email, subject: `Result: ${p.result === "hit" ? "Hit!" : p.result === "miss" ? "Miss" : "Void"}`, text });
        results++;
      }
    }
  }
  return { reminders, results };
}
