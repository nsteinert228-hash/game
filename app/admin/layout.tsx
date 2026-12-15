import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

const LINKS = [
  ["/admin", "Pipeline"],
  ["/admin/cards", "Cards"],
  ["/admin/cards/new", "New card"],
  ["/admin/audit", "Audit log"],
  ["/admin/report", "Report"],
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/signin?callbackUrl=/admin");
  if (user.role !== "admin") redirect("/");
  return (
    <div className="admin -mx-4 mt-2 px-4">
      <nav aria-label="Admin" className="mb-4 flex flex-wrap gap-1 border-b border-line pb-2 text-sm">
        {LINKS.map(([href, label]) => (
          <a key={href} href={href} className="rounded-lg px-3 py-1.5 hover:bg-panel">
            {label}
          </a>
        ))}
      </nav>
      {children}
    </div>
  );
}
