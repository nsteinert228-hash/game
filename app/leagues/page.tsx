import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { LeaguesClient } from "./LeaguesClient";

export const metadata = { title: "Leagues" };

export default async function LeaguesPage() {
  if (!(await currentUser())) redirect("/signin?callbackUrl=/leagues");
  return <LeaguesClient />;
}
