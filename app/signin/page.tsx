import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn, googleEnabled } from "@/auth";
import { rateLimit } from "@/lib/ratelimit";
import { AppError } from "@/lib/errors";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Sign in" };

function safeCallback(url: string | undefined): string {
  return url && url.startsWith("/") && !url.startsWith("//") ? url : "/";
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; error?: string }> }) {
  const sp = await searchParams;
  const callbackUrl = safeCallback(sp.callbackUrl);
  const user = await currentUser();
  if (user) redirect(`/welcome?next=${encodeURIComponent(callbackUrl)}`);
  const after = `/welcome?next=${encodeURIComponent(callbackUrl)}`;

  async function emailSignIn(formData: FormData) {
    "use server";
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect(`/signin?error=email&callbackUrl=${encodeURIComponent(callbackUrl)}`);
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "unknown";
    try {
      await rateLimit("signup", ip);
    } catch (e) {
      if (e instanceof AppError) redirect(`/signin?error=rate&callbackUrl=${encodeURIComponent(callbackUrl)}`);
      throw e;
    }
    try {
      // redirect: false so we land on our own check-email page, not Auth.js's default one.
      await signIn("nodemailer", { email, redirectTo: after, redirect: false });
    } catch (e) {
      if (e instanceof AuthError) redirect(`/signin?error=send&callbackUrl=${encodeURIComponent(callbackUrl)}`);
      throw e;
    }
    redirect("/signin/check-email");
  }

  async function googleSignIn() {
    "use server";
    await signIn("google", { redirectTo: after });
  }

  const errors: Record<string, string> = {
    email: "Enter a valid email address.",
    rate: "Too many sign-up attempts from this network. Try again in an hour.",
    send: "We couldn't send the email. Try again.",
    Verification: "That sign-in link has expired or was already used. Request a new one.",
    AccessDenied: "That account can't sign in.",
  };

  return (
    <div className="mt-6 space-y-6">
      <div>
        <h1 className="font-display text-3xl">Lock in your pick</h1>
        <p className="mt-2 text-muted">Free to play. One pick a day. Sign in with a link — no password.</p>
      </div>
      {sp.error && (
        <p role="alert" className="rounded-xl bg-miss/15 px-3 py-2 text-sm text-miss">
          {errors[sp.error] ?? "Something went wrong. Try again."}
        </p>
      )}
      <form action={emailSignIn} className="space-y-3">
        <label className="block">
          <span className="text-sm font-semibold">Email</span>
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            className="mt-1 block w-full rounded-xl border border-line bg-panel px-4 py-3 text-lg"
            placeholder="you@example.com"
          />
        </label>
        <button type="submit" className="w-full rounded-2xl bg-accent px-5 py-4 text-lg font-bold text-accent-ink">
          Email me a sign-in link
        </button>
      </form>
      {googleEnabled && (
        <form action={googleSignIn}>
          <button type="submit" className="w-full rounded-2xl border border-line px-5 py-4 font-semibold hover:bg-panel-2">
            Continue with Google
          </button>
        </form>
      )}
      <p className="text-xs text-muted">You must be 18 or older. We never show your email, date of birth or location publicly.</p>
    </div>
  );
}
