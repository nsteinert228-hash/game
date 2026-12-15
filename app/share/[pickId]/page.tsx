import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadShare } from "@/lib/share";
import { appUrl } from "@/lib/email";
import { ShareButton } from "@/components/ShareButton";

type Params = { params: Promise<{ pickId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const s = await loadShare((await params).pickId);
  if (!s) return { title: "Ball Up Top" };
  const title = `${s.displayName}: ${s.playerName} ${s.statLine} for ${s.worth}`;
  return { title, openGraph: { title, description: "One player. One line. One pick a day." }, twitter: { card: "summary_large_image", title } };
}

const RESULT: Record<string, string> = { hit: "Hit", miss: "Miss", void: "Void", pending: "Locked in" };

export default async function SharePage({ params }: Params) {
  const s = await loadShare((await params).pickId);
  if (!s) notFound();
  const color = s.result === "hit" ? "text-hit" : s.result === "miss" ? "text-miss" : "text-text";
  return (
    <div className="animate-rise mt-6 space-y-3">
      <article className="rounded-3xl border border-line bg-panel p-7">
        <div className="eyebrow flex justify-between gap-4">
          <span className="truncate">{s.displayName}</span>
          <span className="shrink-0 tabular">{s.gameDay}</span>
        </div>
        <div className="mt-4 font-display text-4xl leading-none font-semibold tracking-[-0.035em]">{s.playerName}</div>
        <div className="mt-2 text-sm text-muted">{s.matchup}</div>
        <div className="mt-7 flex items-end justify-between gap-4 border-t border-line pt-5">
          <div>
            <div className="eyebrow">Pick</div>
            <div className="mt-1 text-lg font-medium">{s.statLine}</div>
          </div>
          <div className="text-right">
            <div className="eyebrow">Worth</div>
            <div className="mt-1 font-display text-5xl leading-[0.9] font-semibold tracking-[-0.04em] text-accent tabular">{s.worth}</div>
          </div>
        </div>
        <div className={`mt-6 font-display text-6xl leading-none font-semibold tracking-[-0.04em] ${color}`}>{RESULT[s.result]}</div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {s.finalStatValue != null && <span>Final {s.finalStatValue}</span>}
          {s.points != null && s.points > 0 && <span>+{s.points.toLocaleString("en-US")} points</span>}
          <span>Streak tier {s.tier}x</span>
        </div>
      </article>
      <ShareButton url={appUrl(`/share/${s.pickId}`)} text={`${s.playerName} ${s.statLine} for ${s.worth}: ${RESULT[s.result]}`} className="w-full" />
      <a href="/" className="btn btn-solid w-full">
        Make today&apos;s pick
      </a>
    </div>
  );
}
