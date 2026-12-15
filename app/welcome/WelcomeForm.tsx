"use client";
import { useState } from "react";
import { COUNTRIES, US_STATES } from "@/lib/regions";

export function WelcomeForm({ next, initial }: { next: string; initial: { displayName: string; dateOfBirth: string; region: string } }) {
  const [form, setForm] = useState({ ...initial, ageConfirmed: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.ageConfirmed) return setError("Please confirm you are 18 or older.");
    setBusy(true);
    const res = await fetch("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: form.displayName.trim(),
        ...(initial.dateOfBirth ? {} : { dateOfBirth: form.dateOfBirth }),
        region: form.region,
        ageConfirmed: true,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      return setError(j?.error?.message ?? "Could not save");
    }
    window.location.href = next;
  }

  const input = "mt-1 block w-full rounded-xl border border-line bg-panel px-4 py-3 text-base";
  return (
    <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
      <h1 className="font-display text-3xl">Almost there</h1>
      <p className="text-muted">Pick a display name for the leaderboards. Date of birth and location are private.</p>
      <label className="block">
        <span className="text-sm font-semibold">Display name</span>
        <input
          className={input}
          required
          minLength={3}
          maxLength={20}
          pattern="[A-Za-z0-9_.\-]+"
          autoComplete="nickname"
          value={form.displayName}
          onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          aria-describedby="dn-help"
        />
        <span id="dn-help" className="text-xs text-muted">
          3–20 characters: letters, numbers, dot, dash, underscore.
        </span>
      </label>
      <label className="block">
        <span className="text-sm font-semibold">Date of birth</span>
        <input
          className={input}
          type="date"
          required
          disabled={Boolean(initial.dateOfBirth)}
          value={form.dateOfBirth}
          max={new Date().toISOString().slice(0, 10)}
          onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold">State or country</span>
        <select className={input} required value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })}>
          <option value="">Choose…</option>
          <optgroup label="United States">
            {US_STATES.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </optgroup>
          <optgroup label="Other countries">
            {COUNTRIES.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <label className="flex items-start gap-3 rounded-xl border border-line bg-panel p-3">
        <input
          type="checkbox"
          className="mt-1 h-5 w-5 accent-[#c8f53b]"
          checked={form.ageConfirmed}
          onChange={(e) => setForm({ ...form, ageConfirmed: e.target.checked })}
        />
        <span className="text-sm">I confirm I am 18 or older.</span>
      </label>
      {error && (
        <p role="alert" className="rounded-xl bg-miss/15 px-3 py-2 text-sm text-miss">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="w-full rounded-2xl bg-accent px-5 py-4 text-lg font-bold text-accent-ink disabled:opacity-50">
        {busy ? "Saving…" : "Start playing"}
      </button>
    </form>
  );
}
