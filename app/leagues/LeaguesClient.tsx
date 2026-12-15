"use client";
import { useEffect, useState } from "react";

interface L {
  id: string;
  name: string;
  inviteCode: string;
  inviteUrl: string;
  members: number;
  isOwner: boolean;
}

export function LeaguesClient() {
  const [leagues, setLeagues] = useState<L[] | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const r = await fetch("/api/leagues");
    if (r.ok) setLeagues((await r.json()).leagues);
  }
  useEffect(() => {
    void load();
  }, []);

  async function post(url: string, body: unknown) {
    setMsg(null);
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) return setMsg(j.error?.message ?? "Something went wrong");
    await load();
    return j;
  }

  const input = "min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 py-3";
  return (
    <div className="mt-4 space-y-6">
      <h1 className="font-display text-3xl">Leagues</h1>
      {msg && <p role="alert" className="rounded-xl bg-miss/15 px-3 py-2 text-sm text-miss">{msg}</p>}
      <section className="space-y-2">
        {leagues === null && <p className="text-muted">Loading…</p>}
        {leagues?.length === 0 && <p className="text-muted">You&apos;re not in any private leagues yet.</p>}
        {leagues?.map((l) => (
          <a key={l.id} href={`/leagues/${l.id}`} className="flex items-center justify-between rounded-2xl border border-line bg-panel p-4 hover:bg-panel-2">
            <span>
              <span className="block font-semibold">{l.name}</span>
              <span className="text-sm text-muted">
                {l.members} member{l.members === 1 ? "" : "s"}
                {l.isOwner ? " · owner" : ""}
              </span>
            </span>
            <span aria-hidden="true" className="text-muted">›</span>
          </a>
        ))}
      </section>
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const j = await post("/api/leagues", { name });
          if (j) setName("");
        }}
      >
        <h2 className="font-semibold">Create a league</h2>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="lname">League name</label>
          <input id="lname" className={input} value={name} onChange={(e) => setName(e.target.value)} minLength={3} maxLength={40} required placeholder="League name" />
          <button className="rounded-xl bg-accent px-4 font-bold text-accent-ink">Create</button>
        </div>
      </form>
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const j = await post("/api/leagues/join", { inviteCode: code });
          if (j) setCode("");
        }}
      >
        <h2 className="font-semibold">Join with a code</h2>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="lcode">Invite code</label>
          <input id="lcode" className={`${input} uppercase`} value={code} onChange={(e) => setCode(e.target.value)} required placeholder="INVITE CODE" autoCapitalize="characters" />
          <button className="rounded-xl border border-line px-4 font-semibold">Join</button>
        </div>
      </form>
    </div>
  );
}
