import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, json, route } from "@/lib/api";
import { joinLeague } from "@/lib/leagues";
import { requireUser } from "@/lib/session";

const Join = z.object({ inviteCode: z.string().trim().min(4).max(16) });

export const POST = route(async (req: NextRequest) => {
  const user = await requireUser();
  const { inviteCode } = await body(req, Join);
  const league = await joinLeague(user.id, inviteCode);
  return json({ league: { id: league.id, name: league.name } });
});
