import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentUser, profileComplete } from "@/lib/session";
import { safeCallback } from "@/lib/session-cookie";
import { WelcomeForm } from "./WelcomeForm";

export const metadata = { title: "Set up your profile" };

export default async function Welcome({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  const next = safeCallback(sp.next);
  const user = await currentUser();
  if (!user) redirect(`/signin?callbackUrl=${encodeURIComponent(next)}`);
  if (profileComplete(user)) redirect(next);
  return (
    <WelcomeForm
      next={next}
      email={user.email}
      hasPassword={(await prisma.passwordCredential.count({ where: { userId: user.id } })) > 0}
      initial={{
        displayName: user.displayName ?? "",
        dateOfBirth: user.dateOfBirth?.toISOString().slice(0, 10) ?? "",
        region: user.region ?? "",
      }}
    />
  );
}
