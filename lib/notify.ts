/**
 * User notifications. Pick reminders and result emails are opt-in
 * (spec 5); notices that a user's pick was voided or replaced are
 * transactional and always sent.
 */
import { gameConfig } from "@/config/game";
import { prisma } from "@/lib/db";
import { appUrl, sendEmail } from "@/lib/email";
import { log } from "@/lib/log";
import { z } from "zod";

export const NotificationPrefsSchema = z.object({
  reminderEmail: z.boolean().default(false),
  resultEmail: z.boolean().default(false),
});
export type NotificationPrefs = z.infer<typeof NotificationPrefsSchema>;

export function parsePrefs(v: unknown): NotificationPrefs {
  const r = NotificationPrefsSchema.safeParse(v ?? {});
  return r.success ? r.data : { reminderEmail: false, resultEmail: false };
}

/** Record a notification once; returns false if it was already sent. */
export async function claimNotification(userId: string, kind: string, cardId: string, channel = "email"): Promise<boolean> {
  try {
    await prisma.notificationLog.create({ data: { userId, kind, cardId, channel } });
    return true;
  } catch {
    return false;
  }
}

export async function notifyPickersOfVoid(
  userIds: string[],
  card: { id: string; playerName: string; statType: string },
  replacement: { playerName: string; statType: string } | null,
): Promise<number> {
  const users = await prisma.user.findMany({ where: { id: { in: userIds }, deletedAt: null } });
  let sent = 0;
  const stat = (s: string) => gameConfig.STAT_LABELS[s as keyof typeof gameConfig.STAT_LABELS]?.plural ?? s;
  for (const u of users) {
    if (!(await claimNotification(u.id, replacement ? "card_replaced" : "card_voided", card.id))) continue;
    const text = replacement
      ? `Today's card (${card.playerName}, ${stat(card.statType)}) was voided and replaced with ${replacement.playerName}, ${stat(replacement.statType)}. Your earlier pick no longer counts. Make a new pick before lock: ${appUrl("/")}`
      : `Today's card (${card.playerName}, ${stat(card.statType)}) was voided. Your pick will not count and your streak is unaffected.`;
    try {
      await sendEmail({ to: u.email, subject: replacement ? "Today's card was replaced" : "Today's card was voided", text });
      sent++;
    } catch (e) {
      log("error", "notify_failed", { userId: u.id, error: String(e) });
    }
  }
  return sent;
}
