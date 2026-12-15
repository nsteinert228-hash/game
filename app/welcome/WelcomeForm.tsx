"use client";
import { useState } from "react";
import { COUNTRIES, US_STATES } from "@/lib/regions";
import { PasswordField } from "@/components/PasswordField";

export function WelcomeForm({
  next,
  email,
  hasPassword,
  initial,
}: {
  next: string;
  email: string;
  hasPassword: boolean;
  initial: { displayName: string; dateOfBirth: string; region: string };
}) {
  const [form, setForm] = useState({ ...initial, ageConfirmed: false });
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.ageConfirmed) return setError("Please confirm you are 18 or older.");
    if (password && [...password].length < 8) return setError("Use at least 8 characters for your password, or leave it empty.");
    setBusy(true);
    const send = (url: string, method: string, body: unknown) =>
      fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const res = await send("/api/me", "PATCH", {
      displayName: form.displayName.trim(),
      ...(initial.dateOfBirth ? {} : { dateOfBirth: form.dateOfBirth }),
      region: form.region,
      ageConfirmed: true,
    });
    if (!res.ok) {
      setBusy(false);
      const j = await res.json().catch(() => null);
      return setError(j?.error?.message ?? "Could not save");
    }
    if (password) {
      const pw = await send("/api/me/password", "PUT", { password });
      if (!pw.ok) {
        setBusy(false);
        const j = await pw.json().catch(() => null);
        return setError(j?.error?.message ?? "Could not save your password");
      }
    }
    window.location.href = next;
  }

  const input = "field mt-2";
  return (
    <form onSubmit={submit} className="animate-rise mt-8 space-y-5" noValidate>
      <h1 className="font-display text-4xl font-semibold tracking-[-0.03em]">Almost there</h1>
      <p className="text-muted">Choose the name shown on the leaderboard. Your date of birth and location stay private.</p>
      <label className="block">
        <span className="eyebrow">Display name</span>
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
        <span id="dn-help" className="mt-1 block text-xs text-muted">
          3–20 characters: letters, numbers, dot, dash, underscore.
        </span>
      </label>
      <label className="block">
        <span className="eyebrow">Date of birth</span>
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
        <span className="eyebrow">State or country</span>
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
      {!hasPassword && (
        <>
          {/* Lets a password manager save the password under the right account. */}
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <PasswordField
            label="Password (optional)"
            name="new-password"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            help="Create one to sign in without an email link next time. At least 8 characters."
          />
        </>
      )}
      <label className="flex items-start gap-3 border-y border-line py-4">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5 accent-[var(--color-text)]"
          checked={form.ageConfirmed}
          onChange={(e) => setForm({ ...form, ageConfirmed: e.target.checked })}
        />
        <span className="text-sm">I confirm I am 18 or older.</span>
      </label>
      {error && (
        <p role="alert" className="rounded-xl bg-miss/10 px-3 py-2 text-sm text-miss">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="btn btn-solid w-full text-lg">
        {busy ? "Saving…" : "Start playing"}
      </button>
    </form>
  );
}
