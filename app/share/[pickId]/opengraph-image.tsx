import { ImageResponse } from "next/og";
import { loadShare } from "@/lib/share";
import { LOGO } from "@/lib/logo";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Ball Up Top share card";

const PAPER = "#f5f3ee";
const INK = "#15140f";
const MUTED = "#6b675d";
const BALL = "#f0440e";

export default async function Image({ params }: { params: Promise<{ pickId: string }> }) {
  const s = await loadShare((await params).pickId);
  const result = s ? { hit: "Hit", miss: "Miss", void: "Void", pending: "Locked in" }[s.result] : "";
  const resultColor = s?.result === "hit" ? "#0c7a43" : s?.result === "miss" ? "#c62828" : INK;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: PAPER, color: INK, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
          <svg viewBox={LOGO.word.viewBox} width={(60 * LOGO.word.width) / LOGO.word.height} height={60}>
            <path d={LOGO.b + LOGO.rest} fill={INK} />
            <circle cx={LOGO.ball.cx} cy={LOGO.ball.cy} r={LOGO.ball.r} fill={BALL} />
          </svg>
          <div style={{ fontSize: 26, color: MUTED }}>{s ? s.gameDay : ""}</div>
        </div>
        {s ? (
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 88, fontWeight: 800, letterSpacing: -3, lineHeight: 1 }}>{s.playerName}</div>
            <div style={{ display: "flex", alignItems: "baseline", marginTop: 20 }}>
              <div style={{ fontSize: 44 }}>{s.statLine}</div>
              <div style={{ fontSize: 44, fontWeight: 800, color: BALL, marginLeft: 20 }}>{`for ${s.worth}`}</div>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 88, fontWeight: 800, letterSpacing: -3 }}>One pick a day.</div>
        )}
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", borderTop: `2px solid ${INK}`, paddingTop: 28 }}>
          <div style={{ fontSize: 96, fontWeight: 900, letterSpacing: -4, lineHeight: 1, color: resultColor }}>{result}</div>
          {s ? (
            <div style={{ display: "flex", fontSize: 30, color: MUTED }}>
              <div>{s.displayName}</div>
              <div style={{ marginLeft: 32 }}>{`streak tier ${s.tier}x`}</div>
              {s.points ? <div style={{ marginLeft: 32 }}>{`+${s.points} pts`}</div> : null}
            </div>
          ) : (
            <div style={{ fontSize: 30, color: MUTED }}>balluptop.run</div>
          )}
        </div>
      </div>
    ),
    size,
  );
}
