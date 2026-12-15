import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { body, json, route } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { gameConfig } from "@/config/game";
import { NotificationPrefsSchema, parsePrefs } from "@/lib/notify";
import { isAdult } from "@/lib/picks";
import { displayNameProblem } from "@/lib/profanity";
import { passwordStatus } from "@/lib/password-auth";
import { currentSessionRow, requireUser } from "@/lib/session";
import { streakView } from "@/lib/views";
import { gameDayFor } from "@/lib/gameday";
import { REGION_CODES } from "@/lib/regions";

export const GET = route(async () => {
  const user = await requireUser();
  const byStop = await prisma.$queryRaw<{ multiplier: number; picks: bigint; hits: bigint }[]>`
    SELECT s.multiplier, COUNT(*) AS picks, COUNT(*) FILTER (WHERE p.result = 'hit') AS hits
    FROM "Pick" p JOIN "CardStop" s ON s.id = p."cardStopId"
    WHERE p."userId" = ${user.id}::uuid AND p.result IN ('hit', 'miss')
    GROUP BY s.multiplier ORDER BY s.multiplier`;
  return json({
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      dateOfBirth: user.dateOfBirth?.toISOString().slice(0, 10) ?? null,
      region: user.region,
      role: user.role,
      emailVerified: Boolean(user.emailVerified),
      notificationPrefs: parsePrefs(user.notificationPrefs),
    },
    // Whether a password exists, and whether changing it needs the current one.
    password: await passwordStatus(user.id, await currentSessionRow(user.id)),
    streak: streakView(user, gameDayFor(new Date())),
    hitRateByStop: gameConfig.STOPS.map((s) => {
      const r = byStop.find((b) => b.multiplier === s.multiplier);
      const picks = Number(r?.picks ?? 0);
      const hits = Number(r?.hits ?? 0);
      return { multiplier: s.multiplier, picks, hits, rate: picks ? hits / picks : null };
    }),
  });
});

const Patch = z
  .object({
    displayName: z.string().trim().optional(),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    region: z.enum(REGION_CODES as [string, ...string[]]).optional(),
    ageConfirmed: z.literal(true).optional(),
    notificationPrefs: NotificationPrefsSchema.partial().optional(),
  })
  .strict();

export const PATCH = route(async (req: NextRequest) => {
  const user = await requireUser();
  const input = await body(req, Patch);
  const data: Record<string, unknown> = {};
  if (input.displayName !== undefined && input.displayName !== user.displayName) {
    const problem = displayNameProblem(input.displayName);
    if (problem) throw new AppError("validation_failed", problem);
    const taken = await prisma.user.findFirst({ where: { displayName: { equals: input.displayName, mode: "insensitive" }, id: { not: user.id } } });
    if (taken) throw new AppError("conflict", "That display name is taken");
    data.displayName = input.displayName;
  }
  if (input.dateOfBirth !== undefined) {
    if (user.dateOfBirth && user.dateOfBirth.toISOString().slice(0, 10) !== input.dateOfBirth)
      throw new AppError("conflict", "Date of birth cannot be changed");
    const dob = new Date(`${input.dateOfBirth}T00:00:00Z`);
    if (Number.isNaN(dob.getTime()) || dob.getUTCFullYear() < 1900) throw new AppError("validation_failed", "Invalid date of birth");
    if (!isAdult(dob, new Date())) throw new AppError("validation_failed", "You must be 18 or older to play");
    data.dateOfBirth = dob;
  }
  if (input.region !== undefined) data.region = input.region;
  if (input.ageConfirmed) data.ageConfirmedAt = user.ageConfirmedAt ?? new Date();
  if (input.notificationPrefs) data.notificationPrefs = { ...parsePrefs(user.notificationPrefs), ...input.notificationPrefs };
  const updated = await prisma.user.update({ where: { id: user.id }, data });
  return json({ ok: true, displayName: updated.displayName });
});

/** Account deletion: anonymise the user; picks stay (anonymised) so leaderboards remain reproducible. */
export const DELETE = route(async () => {
  const user = await requireUser();
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.session.deleteMany({ where: { userId: user.id } });
    await tx.account.deleteMany({ where: { userId: user.id } });
    await tx.passwordCredential.deleteMany({ where: { userId: user.id } });
    await tx.abstention.deleteMany({ where: { userId: user.id } });
    await tx.leaderboardEntry.deleteMany({ where: { userId: user.id } });
    await tx.user.update({
      where: { id: user.id },
      data: {
        email: `deleted+${user.id}@deleted.invalid`,
        displayName: null,
        name: null,
        image: null,
        dateOfBirth: null,
        region: null,
        emailVerified: null,
        notificationPrefs: { reminderEmail: false, resultEmail: false },
        deletedAt: now,
      },
    });
    await writeAudit(tx, { actorId: user.id, action: "user.delete", entityType: "user", entityId: user.id });
  });
  return json({ ok: true });
});
