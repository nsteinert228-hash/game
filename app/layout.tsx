import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { Providers } from "@/components/Providers";
import { Wordmark } from "@/components/Wordmark";

// Both fonts are open source (SIL OFL); licences sit next to the files.
const body = localFont({
  src: "./fonts/instrument-sans-latin-wght-normal.woff2",
  variable: "--font-body",
  weight: "400 700",
  display: "swap",
});
const display = localFont({
  src: "./fonts/bricolage-grotesque-latin-wght-normal.woff2",
  variable: "--font-display-face",
  weight: "200 800",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Ball Up Top", template: "%s | Ball Up Top" },
  description: "One player. One line. One pick a day. Free to play.",
  applicationName: "Ball Up Top",
  appleWebApp: { capable: true, title: "Ball Up Top", statusBarStyle: "default" },
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1425" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable}`}>
      <body className="font-sans antialiased">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-text focus:px-4 focus:py-2 focus:text-ink">
            Skip to content
          </a>
          <div className="court-shell mx-auto flex min-h-dvh max-w-xl flex-col">
            <header className="flex items-center justify-between px-5 pt-[max(env(safe-area-inset-top),1rem)] pb-2.5">
              <Wordmark />
              <a href="/rules" className="text-sm text-muted underline-offset-4 hover:text-text hover:underline">
                How it works
              </a>
            </header>
            <main id="main" className="flex-1 px-5 pb-28">
              {children}
            </main>
            <Nav />
          </div>
        </Providers>
      </body>
    </html>
  );
}
