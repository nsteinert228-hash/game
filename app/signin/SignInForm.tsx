"use client";
import { useActionState, useEffect, useState } from "react";
import { PasswordField } from "@/components/PasswordField";
import { signInAction, type SignInState } from "./actions";

type Mode = "link" | "password" | "reset";

const COPY: Record<Mode, { title: string; lead: string; submit: string }> = {
  link: { title: "Sign in", lead: "Free to play. We'll email you a link to sign in.", submit: "Email me a sign-in link" },
  password: { title: "Sign in", lead: "Free to play. Use your email and password.", submit: "Sign in" },
  reset: { title: "New password", lead: "We'll email you a sign-in link. Once you're in, set a new password.", submit: "Email me a sign-in link" },
};

export function SignInForm({ initialMode, callbackUrl, initialError }: { initialMode: "link" | "password"; callbackUrl: string; initialError: string | null }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [state, formAction, pending] = useActionState<SignInState, FormData>(signInAction, { error: initialError });
  const [dismissed, setDismissed] = useState(false);

  // A full page load, so every part of the app sees the new session.
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state]);
  useEffect(() => setDismissed(false), [state]);

  function go(next: Mode) {
    setMode(next);
    setPassword("");
    setDismissed(true);
  }

  const copy = COPY[mode];
  const busy = pending || Boolean(state.redirectTo);
  return (
    <>
      <div>
        <h1 className="font-display text-4xl font-semibold tracking-[-0.03em]">{copy.title}</h1>
        <p className="mt-3 text-muted">{copy.lead}</p>
      </div>
      {state.error && !dismissed && (
        <p role="alert" className="rounded-xl bg-miss/10 px-3 py-2 text-sm text-miss">
          {state.error}
        </p>
      )}
      <form action={formAction} className="space-y-4">
        <input type="hidden" name="mode" value={mode === "password" ? "password" : "link"} />
        <input type="hidden" name="callbackUrl" value={mode === "reset" ? "/profile#password" : callbackUrl} />
        <label className="block">
          <span className="eyebrow">Email</span>
          <input
            name="email"
            type="email"
            required
            autoComplete={mode === "password" ? "username" : "email"}
            inputMode="email"
            autoCapitalize="none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="field mt-2 !text-lg"
            placeholder="you@example.com"
          />
        </label>
        {mode === "password" && <PasswordField label="Password" name="password" autoComplete="current-password" value={password} onChange={setPassword} large />}
        <button type="submit" disabled={busy} className="btn btn-solid w-full text-lg">
          {busy ? "One moment…" : copy.submit}
        </button>
      </form>
      <div className="-mt-2 flex flex-wrap justify-center gap-x-2">
        {mode === "link" ? (
          <button type="button" className="btn btn-text text-sm" onClick={() => go("password")}>
            Sign in with a password
          </button>
        ) : (
          <button type="button" className="btn btn-text text-sm" onClick={() => go("link")}>
            {mode === "reset" ? "Back to sign in" : "Email me a link instead"}
          </button>
        )}
        {mode === "password" && (
          <button type="button" className="btn btn-text text-sm" onClick={() => go("reset")}>
            Forgot password?
          </button>
        )}
      </div>
    </>
  );
}
