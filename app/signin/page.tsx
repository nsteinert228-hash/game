import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signIn, googleEnabled } from "@/auth";
import { currentUser } from "@/lib/session";
import { safeCallback, SIGNIN_MODE_COOKIE } from "@/lib/session-cookie";
import { Logo } from "@/components/Logo";
import { SignInForm } from "./SignInForm";

export const metadata = { title: "Sign in" };

/** Errors Auth.js reports in the URL when an email link fails. */
const LINK_ERRORS: Record<string, string> = {
  Verification: "That sign-in link has expired or was already used. Request a new one.",
  AccessDenied: "That account can't sign in.",
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; error?: string; mode?: string }> }) {
  const sp = await searchParams;
  const callbackUrl = safeCallback(sp.callbackUrl);
  const after = `/welcome?next=${encodeURIComponent(callbackUrl)}`;
  const user = await currentUser();
  if (user) redirect(after);
  // Open on the password form for a browser that has signed in with one before.
  const remembered = (await cookies()).get(SIGNIN_MODE_COOKIE)?.value;
  const initialMode = sp.mode === "password" || (sp.mode !== "link" && remembered === "password") ? "password" : "link";

  async function googleSignIn() {
    "use server";
    await signIn("google", { redirectTo: after });
  }

  return (
    <div className="animate-rise mt-8 space-y-7">
      <Logo className="h-14" />
      <SignInForm
        initialMode={initialMode}
        callbackUrl={callbackUrl}
        initialError={sp.error ? (LINK_ERRORS[sp.error] ?? "Something went wrong. Try again.") : null}
      />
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
