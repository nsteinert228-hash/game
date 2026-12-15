import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadShare } from "@/lib/share";
import { appUrl } from "@/lib/email";
import { ShareButton } from "@/components/ShareButton";

type Params = { params: Promise<{ pickId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const s = await loadShare((await params).pickId);
  if (!s) return { title: "Daily Pick" };
  const title = `${s.displayName}: ${s.playerName} ${s.statLine} at ${s.multiplier}`;
  return { title, openGraph: { title, description: "One pick a day. Build your streak." }, twitter: { card: "summary_large_image", title } };
}

const RESULT: Record<string, string> = { hit: "HIT", miss: "MISS", void: "VOID", pending: "LOCKED IN" };

export default async function SharePage({ params }: Params) {
  const s = await loadShare((await params).pickId);
  if (!s) notFound();
  const color = s.result === "hit" ? "text-hit" : s.result === "miss" ? "text-miss" : "text-accent";
  return (
    <div className="mt-6 space-y-4">
      <article className="rounded-3xl border border-line bg-panel p-6 text-center">
        <div className="text-xs uppercase tracking-widest text-muted">
          {s.displayName} · {s.gameDay}
        </div>
        <div className="mt-3 font-display text-3xl">{s.playerName}</div>
        <div className="text-muted">{s.matchup}</div>
        <div className="mt-4 text-xl">{s.statLine}</div>
        <div className="font-display text-6xl text-accent">{s.multiplier}</div>
        <div className={`mt-4 font-display text-4xl ${color}`}>{RESULT[s.result]}</div>
        {s.finalStatValue != null && <div className="text-muted">Final: {s.finalStatValue}</div>}
        {s.points != null && s.points > 0 && <div className="mt-1 text-lg">+{s.points} points</div>}
        <div className="mt-2 text-sm text-muted">Streak tier {s.tier}x</div>
      </article>
      <ShareButton url={appUrl(`/share/${s.pickId}`)} text={`${s.playerName} ${s.statLine} at ${s.multiplier}: ${RESULT[s.result]}`} className="w-full" />
      <a href="/" className="block rounded-xl bg-accent py-3 text-center font-bold text-accent-ink">Make today&apos;s pick</a>
    </div>
  );
}
