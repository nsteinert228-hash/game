/** Fixed-window rate limiter stored in Postgres (works across serverless instances). */
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";

export const LIMITS = {
  pick: { max: 10, windowSeconds: 60 },
  signup: { max: 5, windowSeconds: 3600 },
  /** Password attempts for one email address, right or wrong. */
  passwordSignIn: { max: 10, windowSeconds: 900 },
  /** Password attempts from one network, across all addresses. */
  passwordSignInIp: { max: 40, windowSeconds: 900 },
  /** Password changes by one signed-in player (each may test a current password). */
  passwordChange: { max: 10, windowSeconds: 3600 },
} as const;

export async function rateLimit(kind: keyof typeof LIMITS, subject: string, now: Date = new Date()): Promise<void> {
  if (process.env.DISABLE_RATE_LIMITS === "1") return;
  const { max, windowSeconds } = LIMITS[kind];
  const windowStart = new Date(Math.floor(now.getTime() / (windowSeconds * 1000)) * windowSeconds * 1000);
  const key = `${kind}:${subject}`;
  const row = await prisma.rateLimit.upsert({
    where: { key_windowStart: { key, windowStart } },
    create: { key, windowStart, count: 1 },
    update: { count: { increment: 1 } },
  });
  if (row.count > max) throw new AppError("rate_limited", "Too many requests. Try again shortly.");
}
