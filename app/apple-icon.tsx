import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0a0f1f", color: "#c8f53b", fontSize: 100, fontWeight: 900 }}>
        DP
      </div>
    ),
    size,
  );
}
