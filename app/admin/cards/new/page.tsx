import { gameDayFor } from "@/lib/gameday";
import { CardEditor } from "./CardEditor";

export default async function NewCard({ searchParams }: { searchParams: Promise<{ replaces?: string; gameDay?: string }> }) {
  const sp = await searchParams;
  return <CardEditor replaces={sp.replaces ?? null} initialGameDay={sp.gameDay ?? gameDayFor(new Date())} />;
}
