"use client";
import { stopPoints } from "@/config/game";
import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { regionName } from "@/lib/regions";
import { SeasonStatus, type SeasonStreak } from "@/components/SeasonStatus";

interface Me {
  user: { displayName: string | null; email: string; region: string | null; notificationPrefs: { reminderEmail: boolean; resultEmail: boolean } };
  streak: SeasonStreak & { currentHitStreak: number; bestStreakSteps: number };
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
          {me.user.email} · {regionName(me.user.region)} (private)
        </p>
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
