import NextAuth, { type DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import Nodemailer from "next-auth/providers/nodemailer";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/session-cookie";

declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
  }
}

const providers = [
  Nodemailer({
    server: process.env.SMTP_URL || "smtp://localhost:25",
    from: process.env.EMAIL_FROM ?? "Ball Up Top <noreply@example.com>",
    maxAge: 30 * 60,
    async sendVerificationRequest({ identifier, url }) {
      await sendEmail({
        to: identifier,
        subject: "Your Ball Up Top sign-in link",
        text: `Sign in to Ball Up Top:\n\n${url}\n\nThe link expires in 30 minutes. If you did not ask for it, ignore this email.`,
        html: `<p>Sign in to Ball Up Top:</p><p><a href="${url}">Sign in</a></p><p>The link expires in 30 minutes.</p>`,
      });
    },
  }),
  ...(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET
    ? [Google({ allowDangerousEmailAccountLinking: true })] // Google verifies email: keeps one account per email
    : []),
];

export const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  // Password sign-in (lib/password-auth.ts) creates the same database sessions.
  session: { strategy: "database", maxAge: SESSION_MAX_AGE_SECONDS },
  providers,
  pages: { signIn: "/signin", verifyRequest: "/signin/check-email", error: "/signin" },
  trustHost: true,
  callbacks: {
    async signIn({ user }) {
      // Deleted (anonymised) accounts cannot sign in.
      if (user?.id) {
        const u = await prisma.user.findUnique({ where: { id: user.id }, select: { deletedAt: true } });
        if (u?.deletedAt) return false;
      }
      return true;
    },
    session({ session, user }) {
      // Auth.js passes the whole session and user rows here. Return only what
      // the app reads, so the session token and private profile fields are
      // never sent to the browser by /api/auth/session.
      return {
        user: { id: user.id, email: user.email, name: user.name ?? null, image: user.image ?? null },
        expires: new Date(session.expires).toISOString(),
      };
    },
  },
});
