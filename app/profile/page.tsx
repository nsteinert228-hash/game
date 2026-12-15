import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { ProfileClient } from "./ProfileClient";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/signin?callbackUrl=/profile");
  return <ProfileClient isAdmin={user.role === "admin"} />;
}
