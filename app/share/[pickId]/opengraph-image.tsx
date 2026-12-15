import { ImageResponse } from "next/og";
import { loadShare } from "@/lib/share";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Daily Pick share card";

export default async function Image({ params }: { params: Promise<{ pickId: string }> }) {
  const s = await loadShare((await params).pickId);
  const result = s ? { hit: "HIT", miss: "MISS", void: "VOID", pending: "LOCKED IN" }[s.result] : "";
  const resultColor = s?.result === "hit" ? "#34d399" : s?.result === "miss" ? "#fb7185" : "#c8f53b";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#0a0f1f", color: "#eef1fb", fontFamily: "sans-serif" }}>
        <div style={{ fontSize: 28, color: "#94a0c4", letterSpacing: 4 }}>DAILY PICK{s ? ` · ${s.gameDay}` : ""}</div>
        {s ? (
          <>
            <div style={{ fontSize: 72, fontWeight: 800, marginTop: 20 }}>{s.playerName}</div>
            <div style={{ fontSize: 40, marginTop: 8 }}>{s.statLine}</div>
            <div style={{ display: "flex", alignItems: "baseline", marginTop: 24 }}>
              <div style={{ fontSize: 120, fontWeight: 900, color: "#c8f53b" }}>{s.multiplier}</div>
              <div style={{ fontSize: 90, fontWeight: 900, color: resultColor, marginLeft: 48 }}>{result}</div>
            </div>
            <div style={{ fontSize: 30, color: "#94a0c4", marginTop: 12 }}>
              {s.displayName} · streak tier {s.tier}x{s.points ? ` · +${s.points} pts` : ""}
            </div>
          </>
        ) : (
          <div style={{ fontSize: 64, fontWeight: 800, marginTop: 20 }}>One pick a day.</div>
        )}
      </div>
    ),
    size,
  );
}
