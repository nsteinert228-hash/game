import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { json, route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { JOBS } from "@/lib/pipeline";
import { JOB_NAMES, type JobName } from "@/lib/pipeline/jobs";
import { getProviders } from "@/lib/providers";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function handle(req: NextRequest, ctx: { params: Promise<{ job: string }> }) {
  if (!authorised(req)) throw new AppError("unauthorized", "Missing or invalid cron secret");
  const { job } = await ctx.params;
  if (!JOB_NAMES.includes(job as JobName)) throw new AppError("not_found", `Unknown job ${job}`);
  const result = await JOBS[job as JobName]({ now: new Date(), providers: getProviders() });
  return json(result, { status: result.outcome === "failed" ? 500 : 200 });
}

// Vercel Cron sends GET with "Authorization: Bearer $CRON_SECRET"; POST is also accepted.
export const GET = route(handle);
export const POST = route(handle);
