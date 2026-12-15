"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { AppError } from "@/lib/errors";
import { isEmail, normalizeEmail, signInWithPassword } from "@/lib/password-auth";
import { rateLimit } from "@/lib/ratelimit";
import { safeCallback, secureCookies, sessionCookieName, SIGNIN_MODE_COOKIE } from "@/lib/session-cookie";

export interface SignInState {
  error: string | null;
  /** Set after a password sign-in: the browser loads this page to pick up the new session. */
  redirectTo?: string;
}

/** The sign-in form: an email link, or an email and password. */
export async function signInAction(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const after = `/welcome?next=${encodeURIComponent(safeCallback(String(formData.get("callbackUrl") ?? "")))}`;
  if (!isEmail(email)) return { error: "Enter a valid email address." };
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "unknown";

  if (formData.get("mode") === "password") {
    const password = String(formData.get("password") ?? "");
    if (!password) return { error: "Enter your password." };
    let session;
    try {
      session = await signInWithPassword({ email, password, ip });
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      return { error: e.code === "rate_limited" ? "Too many attempts. Wait a few minutes, or use an email link." : e.message };
    }
    const secure = secureCookies(h);
    const jar = await cookies();
    jar.set(sessionCookieName(secure), session.sessionToken, { httpOnly: true, sameSite: "lax", path: "/", secure, expires: session.expires });
    jar.set(SIGNIN_MODE_COOKIE, "password", { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: 400 * 24 * 3600 });
    return { error: null, redirectTo: after };
  }

  try {
    await rateLimit("signup", ip);
  } catch (e) {
    if (e instanceof AppError) return { error: "Too many sign-in emails from this network. Try again in an hour." };
    throw e;
  }
  try {
    // redirect: false so we land on our own check-email page, not Auth.js's default one.
    await signIn("nodemailer", { email, redirectTo: after, redirect: false });
  } catch (e) {
    if (e instanceof AuthError) return { error: "We couldn't send the email. Try again." };
    throw e;
  }
  redirect("/signin/check-email");
}
