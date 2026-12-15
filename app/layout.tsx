import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { Providers } from "@/components/Providers";

export const metadata: Metadata = {
  title: { default: "Daily Pick", template: "%s · Daily Pick" },
  description: "One player. One stat. One pick a day. Free to play.",
  applicationName: "Daily Pick",
  appleWebApp: { capable: true, title: "Daily Pick", statusBarStyle: "black-translucent" },
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
};

export const viewport: Viewport = {
  themeColor: "#0a0f1f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-ink">
            Skip to content
          </a>
          <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
            <header className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-2">
              <a href="/" className="font-display text-lg tracking-tight">
                DAILY<span className="text-accent">PICK</span>
              </a>
              <a href="/rules" className="text-sm text-muted underline-offset-4 hover:underline">
                How to play
              </a>
            </header>
            <main id="main" className="flex-1 px-4 pb-28">
              {children}
            </main>
            <Nav />
          </div>
        </Providers>
      </body>
    </html>
  );
}
