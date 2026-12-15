import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, clientIp, json, route } from "@/lib/api";
import { submitPick } from "@/lib/picks";
import { rateLimit } from "@/lib/ratelimit";
import { requireUser } from "@/lib/session";
import { pickView } from "@/lib/views";

const Body = z.object({ cardId: z.string().uuid(), cardStopId: z.string().uuid() });

export const PUT = route(async (req: NextRequest) => {
  const user = await requireUser();
  await rateLimit("pick", user.id);
  const { cardId, cardStopId } = await body(req, Body);
  const pick = await submitPick({ userId: user.id, cardId, cardStopId, ip: clientIp(req), userAgent: req.headers.get("user-agent") });
  return json({ pick: pickView(pick) });
});
