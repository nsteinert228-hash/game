"use client";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";

const ITEMS = [
  { href: "/", label: "Today", icon: "M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" },
  { href: "/leaderboard", label: "Leaders", icon: "M8 21V11m4 10V5m4 16v-7" },
  { href: "/leagues", label: "Leagues", icon: "M17 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.9M14 3.1a4 4 0 0 1 0 7.8M10 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" },
  { href: "/history", label: "History", icon: "M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2" },
  { href: "/profile", label: "Profile", icon: "M20 21a8 8 0 1 0-16 0m12-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" },
];

export function Nav() {
  const path = usePathname();
  const { data } = useSession();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex max-w-xl justify-around">
        {ITEMS.map((it) => {
          const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
          const href = !data && (it.href === "/history" || it.href === "/profile" || it.href === "/leagues") ? `/signin?callbackUrl=${encodeURIComponent(it.href)}` : it.href;
          return (
            <li key={it.href} className="flex-1">
              <a
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${active ? "text-accent" : "text-muted hover:text-text"}`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={it.icon} />
                </svg>
                {it.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
