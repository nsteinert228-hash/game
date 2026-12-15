import { ImageResponse } from "next/og";
import { LOGO, LOGO_BALL, LOGO_INK, LOGO_PAPER } from "@/lib/logo";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** The mark on an ink tile: the "b" with the ball up top. */
export default function AppleIcon() {
  const h = size.height * 0.62;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: LOGO_INK }}>
        <svg viewBox={LOGO.mark.viewBox} width={(h * LOGO.mark.width) / LOGO.mark.height} height={h}>
          <path d={LOGO.b} fill={LOGO_PAPER} />
          <circle cx={LOGO.ball.cx} cy={LOGO.ball.cy} r={LOGO.ball.r} fill={LOGO_BALL} />
        </svg>
      </div>
    ),
    size,
  );
}
