/**
 * Admin alerts (spec 3A.7): email to admins plus a Slack-compatible webhook.
 * Each alert has a dedupe key so a condition is announced once.
 */
import { prisma, Prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { log } from "@/lib/log";

export type AlertKind =
  | "no_card"
  | "card_replaced"
  | "card_voided"
  | "settlement_held"
  | "job_failing"
  | "provider_down"
  | "pin_invalid";

export async function raiseAlert(kind: AlertKind, dedupeKey: string, message: string, details?: unknown): Promise<boolean> {
  try {
    await prisma.alert.create({
      data: { kind, dedupeKey, message, details: details === undefined ? Prisma.JsonNull : JSON.parse(JSON.stringify(details)) },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false; // already raised
    throw e;
  }
  log("warn", "alert", { kind, dedupeKey, message });

  const recipients = new Set(
    (process.env.ALERT_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const admins = await prisma.user.findMany({ where: { role: "admin", deletedAt: null }, select: { email: true } });
  for (const a of admins) recipients.add(a.email);
  await Promise.allSettled(
    [...recipients].map((to) => sendEmail({ to, subject: `[Ball Up Top] ${kind.replace(/_/g, " ")}`, text: message })),
  );

  const url = process.env.ALERT_WEBHOOK_URL;
  if (url) {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `:rotating_light: *${kind}*: ${message}` }),
    }).catch((err) => log("error", "alert_webhook_failed", { error: String(err) }));
  }
  return true;
}
