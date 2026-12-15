import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/email";
import { currentUser } from "@/lib/session";
import { LeaderboardTable } from "@/components/LeaderboardTable";
import { ShareButton } from "@/components/ShareButton";
import { LeaveLeague } from "./LeaveLeague";

export const metadata = { title: "League" };

export default async function LeaguePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect(`/signin?callbackUrl=/leagues/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const league = await prisma.league.findUnique({ where: { id }, include: { _count: { select: { members: true } } } });
  const member = league && (await prisma.leagueMember.findUnique({ where: { leagueId_userId: { leagueId: id, userId: user.id } } }));
  if (!league || !member) notFound();
  const url = appUrl(`/leagues/join/${league.inviteCode}`);
  return (
    <div className="mt-4 space-y-4">
      <div>
        <a href="/leagues" className="text-sm text-muted">‹ Leagues</a>
        <h1 className="font-display text-3xl">{league.name}</h1>
        <p className="text-sm text-muted">{league._count.members} members</p>
      </div>
      <div className="rounded-2xl border border-line bg-panel p-4">
        <div className="text-xs uppercase tracking-widest text-muted">Invite code</div>
        <div className="font-display text-2xl tracking-widest">{league.inviteCode}</div>
        <ShareButton url={url} text={`Join my Daily Pick league "${league.name}"`} className="mt-3 w-full" />
      </div>
      <LeaderboardTable leagueId={league.id} />
      <LeaveLeague id={league.id} isOwner={league.ownerId === user.id} />
    </div>
  );
}
