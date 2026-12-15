"use client";
import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { regionName } from "@/lib/regions";

interface Me {
  user: { displayName: string | null; email: string; region: string | null; notificationPrefs: { reminderEmail: boolean; resultEmail: boolean } };
  streak: { streakSteps: number; tier: number; currentHitStreak: number; bestStreakSteps: number; totalPoints: number };
  hitRateByStop: { multiplier: number; picks: number; hits: number; rate: number | null }[];
}

export function ProfileClient({ isAdmin }: { isAdmin: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/me").then(async (r) => {
      const j = await r.json();
      setMe(j);
      setName(j.user.displayName ?? "");
    });
  }, []);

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
    <div className="mt-4 space-y-6">
      <h1 className="font-display text-3xl">{me.user.displayName ?? "Profile"}</h1>
      <dl className="grid grid-cols-2 gap-3 text-center">
        {[
          ["Points this season", me.streak.totalPoints.toLocaleString()],
          ["Streak tier", `${me.streak.tier}x`],
          ["Current hit streak", me.streak.currentHitStreak],
          ["Best streak this season", `${me.streak.bestStreakSteps} steps`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-line bg-panel p-3">
            <dt className="text-xs uppercase tracking-widest text-muted">{k}</dt>
            <dd className="font-display text-2xl tabular">{v}</dd>
          </div>
        ))}
      </dl>
      <section>
        <h2 className="mb-2 font-semibold">Hit rate by stop</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-widest text-muted">
              <th scope="col" className="py-1">Stop</th>
              <th scope="col" className="text-right">Picks</th>
              <th scope="col" className="text-right">Hit rate</th>
            </tr>
          </thead>
          <tbody>
            {me.hitRateByStop.map((s) => (
              <tr key={s.multiplier} className="border-t border-line">
                <td className="py-2">{s.multiplier}x</td>
                <td className="text-right tabular">{s.picks}</td>
                <td className="text-right tabular">{s.rate == null ? "–" : `${Math.round(s.rate * 100)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Display name</h2>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void patch({ displayName: name }, "Display name saved");
          }}
        >
          <label htmlFor="dn" className="sr-only">Display name</label>
          <input id="dn" value={name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 py-3" />
          <button className="rounded-xl border border-line px-4">Save</button>
        </form>
        <p className="text-xs text-muted">
          {me.user.email} · {regionName(me.user.region)} (private)
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Notifications</h2>
        {(
          [
            ["reminderEmail", "Email me 2 hours before lock if I haven't picked"],
            ["resultEmail", "Email me my result the next morning"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel p-3">
            <span className="text-sm">{label}</span>
            <input
              type="checkbox"
              role="switch"
              className="h-6 w-6 accent-[#c8f53b]"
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
        <a href="/admin" className="block rounded-xl border border-accent/50 px-4 py-3 text-center text-accent">
          Admin
        </a>
      )}
      <button onClick={() => signOut({ callbackUrl: "/" })} className="w-full rounded-xl border border-line px-4 py-3">
        Sign out
      </button>
      <button
        className="w-full rounded-xl border border-miss/50 px-4 py-3 text-sm text-miss"
        onClick={async () => {
          if (!confirm("Delete your account? Your picks are anonymised and you leave every league. This cannot be undone.")) return;
          const r = await fetch("/api/me", { method: "DELETE" });
          if (r.ok) window.location.href = "/";
        }}
      >
        Delete account
      </button>
    </div>
  );
}
