import { LeaderboardTable } from "@/components/LeaderboardTable";

export const metadata = { title: "Leaderboard" };

export default function LeaderboardPage() {
  return (
    <div className="animate-rise mt-4">
      <h1 className="font-display text-4xl font-semibold tracking-[-0.03em]">Leaderboard</h1>
      <p className="mt-2 mb-5 text-muted">One league. Everyone&apos;s in it.</p>
      <LeaderboardTable />
    </div>
  );
}
