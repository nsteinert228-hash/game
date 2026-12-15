import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, clientIp, json, route } from "@/lib/api";
import { sitOut, submitPick } from "@/lib/picks";
import { rateLimit } from "@/lib/ratelimit";
import { requireUser } from "@/lib/session";
import { pickView } from "@/lib/views";

// Either a pick on one of the card's stops, or sitting the card out.
const Body = z.union([
  z.object({ cardId: z.string().uuid(), cardStopId: z.string().uuid() }).strict(),
  z.object({ cardId: z.string().uuid(), sitOut: z.literal(true) }).strict(),
]);

export const PUT = route(async (req: NextRequest) => {
  const user = await requireUser();
  await rateLimit("pick", user.id);
  const input = await body(req, Body);
  const meta = { userId: user.id, cardId: input.cardId, ip: clientIp(req), userAgent: req.headers.get("user-agent") };
  if ("sitOut" in input) {
    await sitOut(meta);
    return json({ pick: null, satOut: true });
  }
  const pick = await submitPick({ ...meta, cardStopId: input.cardStopId });
  return json({ pick: pickView(pick), satOut: false });
});
