import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, json, route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { setPassword } from "@/lib/password-auth";
import { currentSessionRow, requireUser } from "@/lib/session";
import { secureCookies, SIGNIN_MODE_COOKIE } from "@/lib/session-cookie";

const Put = z.object({ password: z.string().min(1).max(1000), currentPassword: z.string().max(1000).optional() }).strict();

/** Create or change the signed-in player's password. */
export const PUT = route(async (req: NextRequest) => {
  const user = await requireUser();
  const input = await body(req, Put);
  const session = await currentSessionRow(user.id);
  if (!session) throw new AppError("unauthorized", "Sign in required");
  const { created } = await setPassword({ user, session, password: input.password, currentPassword: input.currentPassword || undefined });
  const res = json({ ok: true, created });
  res.cookies.set(SIGNIN_MODE_COOKIE, "password", { path: "/", maxAge: 400 * 24 * 3600, sameSite: "lax", httpOnly: true, secure: secureCookies(req.headers) });
  return res;
});
