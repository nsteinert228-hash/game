import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { User } from "@prisma/client";

/** The signed-in user, loaded fresh from the database (role checked server-side on every request). */
export async function currentUser(): Promise<User | null> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || user.deletedAt) return null;
  return user;
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw new AppError("unauthorized", "Sign in required");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "admin") throw new AppError("forbidden", "Admins only");
  return user;
}

export function profileComplete(u: Pick<User, "displayName" | "dateOfBirth" | "region" | "ageConfirmedAt">): boolean {
  return Boolean(u.displayName && u.dateOfBirth && u.region && u.ageConfirmedAt);
}
