/** Password sign-in and password changes, on top of the same database sessions Auth.js uses. */
import { createHash, randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { hashPassword, needsRehash, PASSWORD_MAX, passwordProblem, verifyPassword } from "@/lib/password";
import { rateLimit } from "@/lib/ratelimit";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/session-cookie";

/** How long after an email-link sign-in a new password can be set without the old one. */
export const FRESH_EMAIL_PROOF_SECONDS = 15 * 60;

const WRONG = "Wrong email or password.";

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

type SessionRef = { id: string; emailProven: boolean; createdAt: Date };

/** A session started by an email link a moment ago proves who is at the keyboard. */
export function hasFreshEmailProof(session: Pick<SessionRef, "emailProven" | "createdAt"> | null, now: Date = new Date()): boolean {
  if (!session?.emailProven) return false;
  const age = now.getTime() - session.createdAt.getTime();
  return age >= 0 && age <= FRESH_EMAIL_PROOF_SECONDS * 1000;
}

export async function passwordStatus(userId: string, session: SessionRef | null, now: Date = new Date()): Promise<{ set: boolean; needsCurrent: boolean }> {
  const set = (await prisma.passwordCredential.count({ where: { userId } })) > 0;
  return { set, needsCurrent: set && !hasFreshEmailProof(session, now) };
}

/**
 * Create or change the signed-in player's password. Changing one needs the
 * current password, unless this session was just started by an email link
 * (the way to reset a forgotten password). Every other session is signed out.
 */
export async function setPassword(input: {
  user: Pick<User, "id" | "email" | "displayName">;
  session: SessionRef;
  password: string;
  currentPassword?: string;
  now?: Date;
}): Promise<{ created: boolean }> {
  const { user, session, password, currentPassword } = input;
  const now = input.now ?? new Date();
  await rateLimit("passwordChange", user.id, now);
  const problem = passwordProblem(password, user);
  if (problem) throw new AppError("validation_failed", problem);

  const existing = await prisma.passwordCredential.findUnique({ where: { userId: user.id } });
  if (existing && !hasFreshEmailProof(session, now)) {
    if (!currentPassword) throw new AppError("forbidden", "Enter your current password.");
    if (!(await verifyPassword(currentPassword, existing.hash))) throw new AppError("forbidden", "Your current password is wrong.");
  }

  const hash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    await tx.passwordCredential.upsert({ where: { userId: user.id }, create: { userId: user.id, hash }, update: { hash } });
    await tx.session.deleteMany({ where: { userId: user.id, id: { not: session.id } } });
    await writeAudit(tx, { actorId: user.id, action: existing ? "user.password_change" : "user.password_create", entityType: "user", entityId: user.id });
  });
  return { created: !existing };
}

let dummy: Promise<string> | null = null;
/** Verified against when there is no account or no password, so both cases take as long as a real check. */
function dummyHash(): Promise<string> {
  return (dummy ??= hashPassword(randomBytes(18).toString("base64")));
}

/**
 * Check an email and password and start a session. Every failure gives the
 * same error, so the answer does not reveal whether the email has an account.
 */
export async function signInWithPassword(input: { email: string; password: string; ip?: string | null; now?: Date }): Promise<{ userId: string; sessionToken: string; expires: Date }> {
  const now = input.now ?? new Date();
  const email = normalizeEmail(input.email);
  await rateLimit("passwordSignInIp", input.ip || "unknown", now);
  await rateLimit("passwordSignIn", createHash("sha256").update(email).digest("hex").slice(0, 32), now);

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, deletedAt: true, password: { select: { hash: true } } } });
  const stored = user && !user.deletedAt ? (user.password?.hash ?? null) : null;
  const plausible = input.password.length > 0 && [...input.password].length <= PASSWORD_MAX;
  const matches = plausible && (await verifyPassword(input.password, stored ?? (await dummyHash())));
  if (!user || !stored || !matches) throw new AppError("unauthorized", WRONG);

  if (needsRehash(stored)) {
    await prisma.passwordCredential.update({ where: { userId: user.id }, data: { hash: await hashPassword(input.password) } });
  }
  const sessionToken = randomBytes(32).toString("hex");
  const expires = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000);
  await prisma.session.create({ data: { sessionToken, userId: user.id, expires, emailProven: false } });
  return { userId: user.id, sessionToken, expires };
}
