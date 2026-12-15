import { redirect } from "next/navigation";
import { currentUser, profileComplete } from "@/lib/session";
import { WelcomeForm } from "./WelcomeForm";

export const metadata = { title: "Set up your profile" };

export default async function Welcome({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  const next = sp.next && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/";
  const user = await currentUser();
  if (!user) redirect(`/signin?callbackUrl=${encodeURIComponent(next)}`);
  if (profileComplete(user)) redirect(next);
  return (
    <WelcomeForm
      next={next}
      initial={{
        displayName: user.displayName ?? "",
        dateOfBirth: user.dateOfBirth?.toISOString().slice(0, 10) ?? "",
        region: user.region ?? "",
      }}
    />
  );
}
