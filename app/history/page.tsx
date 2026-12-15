import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { HistoryClient } from "./HistoryClient";

export const metadata = { title: "History" };

export default async function HistoryPage() {
  if (!(await currentUser())) redirect("/signin?callbackUrl=/history");
  return <HistoryClient />;
}
