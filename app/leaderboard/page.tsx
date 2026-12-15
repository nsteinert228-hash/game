import { LeaderboardTable } from "@/components/LeaderboardTable";

export const metadata = { title: "Leaderboard" };

export default function LeaderboardPage() {
  return (
    <div className="mt-4">
      <h1 className="mb-4 font-display text-3xl">Leaderboard</h1>
      <LeaderboardTable />
    </div>
  );
}
