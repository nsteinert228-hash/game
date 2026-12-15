import { NextResponse } from "next/server";
import { outbox } from "@/lib/email";

/** Development/E2E only: the in-memory email outbox (magic links). Disabled in real deployments. */
export async function GET() {
  if (process.env.ENABLE_DEV_OUTBOX !== "1" || process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 });
  }
  return NextResponse.json({ messages: outbox });
}
