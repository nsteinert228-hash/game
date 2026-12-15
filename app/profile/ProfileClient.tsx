"use client";
import { stopPoints } from "@/config/game";
import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { regionName } from "@/lib/regions";
import { SeasonStatus, type SeasonStreak } from "@/components/SeasonStatus";
import { PasswordField } from "@/components/PasswordField";

interface Me {
  user: { displayName: string | null; email: string; region: string | null; notificationPrefs: { reminderEmail: boolean; resultEmail: boolean } };
  password: { set: boolean; needsCurrent: boolean };
  streak: SeasonStreak & { currentHitStreak: number; bestStreakSteps: number };
  hitRateByStop: { multiplier: number; picks: number; hits: number; rate: number | null }[];
}

export function ProfileClient({ isAdmin }: { isAdmin: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => {
    fetch("/api/me").then(async (r) => {
      const j = await r.json();
      setMe(j);
      setName(j.user.displayName ?? "");
      // Arriving from "Forgot password?": go straight to the password form.
      if (window.location.hash === "#password") requestAnimationFrame(() => document.getElementById("password")?.scrollIntoView());
    });
  }, []);

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!me) return;
    setPwMsg(null);
    setPwBusy(true);
    const created = !me.password.set;
    const r = await fetch("/api/me/password", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: pw.next, ...(me.password.needsCurrent ? { currentPassword: pw.current } : {}) }),
    });
    const j = await r.json().catch(() => null);
    setPwBusy(false);
    if (!r.ok) return setPwMsg({ ok: false, text: j?.error?.message ?? "Could not save your password" });
    setPw({ current: "", next: "" });
    setPwMsg({ ok: true, text: created ? "Password created. Use it with your email next time you sign in." : "Password changed. Your other devices were signed out." });
    const fresh = await fetch("/api/me").then((res) => res.json()).catch(() => null);
    setMe({ ...me, password: fresh?.password ?? { set: true, needsCurrent: true } });
  }

  async function patch(body: unknown, okMsg: string) {
    setMsg(null);
    const r = await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    setMsg(r.ok ? okMsg : j.error?.message ?? "Could not save");
    if (r.ok) setMe((m) => (m ? { ...m, user: { ...m.user, ...(body as object) } } : m));
  }

  if (!me) return <p className="mt-6 text-muted">Loading…</p>;
  const prefs = me.user.notificationPrefs;
  return (
    <div className="animate-rise mt-4 space-y-8">
      <h1 className="font-display text-4xl font-semibold tracking-[-0.03em]">{me.user.displayName ?? "Profile"}</h1>
      <div>
        <SeasonStatus streak={me.streak} />
        <dl className="grid grid-cols-2 border-b border-line">
          {[
            ["Hits in a row", me.streak.currentHitStreak],
            ["Most steps this season", me.streak.bestStreakSteps],
          ].map(([k, v], i) => (
            <div key={k} className={`py-4 ${i ? "border-l border-line pl-5" : ""}`}>
              <dt className="eyebrow">{k}</dt>
              <dd className="mt-1 font-display text-3xl font-semibold tabular">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <section>
        <h2 className="eyebrow mb-2">Hit rate by points</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted">
              <th scope="col" className="py-2 font-normal">Worth</th>
              <th scope="col" className="text-right font-normal">Picks</th>
              <th scope="col" className="text-right font-normal">Hit rate</th>
            </tr>
          </thead>
          <tbody>
            {me.hitRateByStop.map((s) => (
              <tr key={s.multiplier} className="border-t border-line">
                <td className="py-2.5 font-semibold tabular">{stopPoints(s.multiplier)}</td>
                <td className="text-right tabular">{s.picks}</td>
                <td className="text-right tabular">{s.rate == null ? "–" : `${Math.round(s.rate * 100)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="space-y-2">
        <h2 className="eyebrow">Display name</h2>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void patch({ displayName: name }, "Display name saved");
          }}
        >
          <label htmlFor="dn" className="sr-only">Display name</label>
          <input id="dn" value={name} onChange={(e) => setName(e.target.value)} className="field min-w-0 flex-1" />
          <button className="btn btn-line">Save</button>
        </form>
        <p className="text-xs text-muted">
          Only you see these: {me.user.email}, {regionName(me.user.region)}.
        </p>
      </section>
      <section id="password" className="scroll-mt-20 space-y-3">
        <h2 className="eyebrow">Password</h2>
        <p className="text-sm text-muted">
          {me.password.set
            ? me.password.needsCurrent
              ? "You can sign in with your email and password."
              : "You just signed in with an email link, so you can set a new password without the old one."
            : "Create a password to sign in without an email link."}
        </p>
        <form className="space-y-3" onSubmit={savePassword}>
          {/* Lets a password manager save the password under the right account. */}
          <input type="email" name="username" autoComplete="username" value={me.user.email} readOnly hidden />
          {me.password.needsCurrent && (
            <PasswordField label="Current password" name="current-password" autoComplete="current-password" value={pw.current} onChange={(current) => setPw({ ...pw, current })} />
          )}
          <PasswordField
            label={me.password.set ? "New password" : "Password"}
            name="new-password"
            autoComplete="new-password"
            value={pw.next}
            onChange={(next) => setPw({ ...pw, next })}
            help="At least 8 characters."
          />
          <button className="btn btn-line w-full" disabled={pwBusy || !pw.next || (me.password.needsCurrent && !pw.current)}>
            {pwBusy ? "Saving…" : me.password.set ? "Change password" : "Create password"}
          </button>
        </form>
        {pwMsg && (
          <p role={pwMsg.ok ? "status" : "alert"} className={`text-sm ${pwMsg.ok ? "text-muted" : "text-miss"}`}>
            {pwMsg.text}
          </p>
        )}
        {me.password.needsCurrent && (
          <p className="text-xs text-muted">Forgot it? Sign out, choose &ldquo;Forgot password?&rdquo; on the sign-in page, and set a new one here.</p>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="eyebrow">Email</h2>
        {(
          [
            ["reminderEmail", "Email me 2 hours before lock if I haven't picked"],
            ["resultEmail", "Email me my result the next morning"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="flex items-center justify-between gap-3 border-b border-line py-3">
            <span className="text-sm">{label}</span>
            <input
              type="checkbox"
              role="switch"
              className="h-6 w-6 accent-[var(--color-text)]"
              checked={prefs[k]}
              onChange={(e) => {
                const notificationPrefs = { ...prefs, [k]: e.target.checked };
                setMe({ ...me, user: { ...me.user, notificationPrefs } });
                void patch({ notificationPrefs }, "Notifications saved");
              }}
            />
          </label>
        ))}
      </section>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      {isAdmin && (
        <a href="/admin" className="btn btn-line w-full">
          Admin
        </a>
      )}
      <button onClick={() => signOut({ callbackUrl: "/" })} className="btn btn-line w-full">
        Sign out
      </button>
      <button
        className="btn btn-text w-full text-sm !text-miss"
        onClick={async () => {
          if (!confirm("Delete your account? Your picks are anonymised and you come off the leaderboard. This cannot be undone.")) return;
          const r = await fetch("/api/me", { method: "DELETE" });
          if (r.ok) window.location.href = "/";
        }}
      >
        Delete account
      </button>
    </div>
  );
}
