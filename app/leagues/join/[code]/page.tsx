import { redirect } from "next/navigation";
import { AppError } from "@/lib/errors";
import { joinLeague } from "@/lib/leagues";
import { currentUser } from "@/lib/session";

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const user = await currentUser();
  if (!user) redirect(`/signin?callbackUrl=${encodeURIComponent(`/leagues/join/${code}`)}`);
  let leagueId: string | null = null;
  let error: string | null = null;
  try {
    leagueId = (await joinLeague(user.id, code)).id;
  } catch (e) {
    error = e instanceof AppError ? e.message : "Could not join";
  }
  if (leagueId) redirect(`/leagues/${leagueId}`);
  return (
    <div className="mt-10 rounded-3xl border border-line bg-panel p-8 text-center">
      <h1 className="font-display text-2xl">Couldn&apos;t join</h1>
      <p className="mt-2 text-muted">{error}</p>
      <a href="/leagues" className="mt-4 inline-block text-accent">Back to leagues</a>
    </div>
  );
}
