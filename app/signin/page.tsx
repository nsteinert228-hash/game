import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn, googleEnabled } from "@/auth";
import { rateLimit } from "@/lib/ratelimit";
import { AppError } from "@/lib/errors";
import { currentUser } from "@/lib/session";
import { Logo } from "@/components/Logo";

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
    <div className="animate-rise mt-8 space-y-7">
      <div>
        <Logo className="mb-6 h-14" />
        <h1 className="font-display text-4xl font-semibold tracking-[-0.03em]">Sign in</h1>
        <p className="mt-3 text-muted">Free to play. We&apos;ll email you a link, so there&apos;s no password.</p>
      </div>
      {sp.error && (
        <p role="alert" className="rounded-xl bg-miss/10 px-3 py-2 text-sm text-miss">
          {errors[sp.error] ?? "Something went wrong. Try again."}
        </p>
      )}
      <form action={emailSignIn} className="space-y-3">
        <label className="block">
          <span className="eyebrow">Email</span>
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            className="field mt-2 !text-lg"
            placeholder="you@example.com"
          />
        </label>
        <button type="submit" className="btn btn-solid w-full text-lg">
          Email me a sign-in link
        </button>
      </form>
      {googleEnabled && (
        <form action={googleSignIn}>
          <button type="submit" className="btn btn-line w-full">
            Continue with Google
          </button>
        </form>
      )}
      <p className="text-xs text-muted">You must be 18 or older. We never show your email, date of birth or location publicly.</p>
    </div>
  );
}
