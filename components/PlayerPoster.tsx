"use client";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { CardView } from "@/lib/views";
import { teamFor, type Portrait } from "@/lib/teams";
import { LocalTime, formatCountdown } from "./Countdown";

export function PlayerPoster({card, portrait, status, lockMs}: {
  card: CardView; portrait?: Portrait | null; status: CardView["status"]; lockMs: number;
}) {
  const [failed, setFailed] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const node = heading.current!;
    // Condense both lines together so a long surname stays intact at phone widths.
    const fit = () => {
      node.style.transform = "scaleX(" + Math.min(1, node.parentElement!.clientWidth / node.offsetWidth) + ")";
    };
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    observer.observe(node.parentElement!);
    fit();
    return () => observer.disconnect();
  }, []);
  const team = teamFor(card.playerTeam);
  const home = teamFor(card.homeTeam)?.code ?? card.homeTeam;
  const away = teamFor(card.awayTeam)?.code ?? card.awayTeam;
  const names = card.playerName.trim().split(/\s+/);
  const first = names.shift()!;
  const last = names.join(" ");
  const longest = Math.max(first.length, last.length);
  const style = {
    "--team": team?.primary ?? "#164eb3", "--stripe": team?.secondary ?? "#ffc72c",
    "--size": Math.min(12.2, 105 / Math.max(longest, 1)) + "cqw",
  } as CSSProperties;
  return <section className="court-hero" style={style} aria-labelledby="card-heading">
    <div className="court-poster">
      <svg aria-hidden="true" viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">
        <g fill="none" stroke="white" opacity=".2">
          {Array.from({length:12},(_,n)=><circle key={n} cx="310" cy="120" r={81+n*7}/>)}
        </g>
        <path fill="var(--stripe)" d="M180 180L330 0H400V180Z"/>
        <path fill="var(--team)" d="M215 180L365 0H371L221 180Z"/>
      </svg>
      {portrait && failed !== portrait.id ?
        <img src={`https://a.espncdn.com/i/headshots/nba/players/full/${portrait.id}.png`} alt=""
          referrerPolicy="no-referrer" onError={()=>setFailed(portrait.id)}/> :
        <div className="court-monogram" aria-hidden="true">{first[0]}{last[0]}</div>}
      <div className="court-copy">
        <span>{card.playerTeam}</span>
        <h1 ref={heading} id="card-heading">{first}{last && <> <br/>{last}</>}</h1>
        <span>{[portrait?.jersey && "#"+portrait.jersey, portrait?.position ?? card.league ?? card.sport, card.statLabel].filter(Boolean).join(" / ")}</span>
      </div>
    </div>
    <div className="court-match">
      <b>{away} @ {home}</b><LocalTime iso={card.startsAt}/>
      <span suppressHydrationWarning>{status === "open" ? "Locks in "+formatCountdown(lockMs) : status === "settled" ? "Final" : status === "locked" ? "Locked" : "Void"}</span>
    </div>
  </section>;
}
