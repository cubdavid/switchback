import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import NextAuth from "next-auth";
import { connection } from "next/server";
import type { Provider } from "next-auth/providers";
import Google from "next-auth/providers/google";
import Nodemailer from "next-auth/providers/nodemailer";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { createTransport } from "nodemailer";
import { db } from "@/lib/db";
import { isAllowedInstructor } from "@/lib/instructors";

export const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

/**
 * Magic links need a mail server in production. Without one the email form is hidden and
 * instructors sign in with Google. Local development prints the link, and tests write it to a file.
 */
export const emailEnabled =
  Boolean(process.env.EMAIL_SERVER) ||
  process.env.NODE_ENV !== "production" ||
  (process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL);

const emailProvider: Provider[] = [
  Nodemailer({
    server: process.env.EMAIL_SERVER || "smtp://localhost:1025",
    from: process.env.EMAIL_FROM,
    async sendVerificationRequest({ identifier, url, provider }) {
      if (process.env.EMAIL_SERVER) {
        const transport = createTransport(provider.server);
        await transport.sendMail({
          to: identifier,
          from: provider.from,
          subject: "Sign in to Switchback",
          text: `Sign in to Switchback:\n${url}\n\nThis link expires in 24 hours. If you did not ask for this email, ignore it.`,
        });
        return;
      }
      // No mail server configured. Local development and automated tests only.
      // The file hook needs two flags and never runs on Vercel.
      if (process.env.MAGIC_LINK_FILE && process.env.E2E_TEST_HOOKS === "1" && !process.env.VERCEL) {
        await mkdir(dirname(process.env.MAGIC_LINK_FILE), { recursive: true });
        await writeFile(process.env.MAGIC_LINK_FILE, url, "utf8");
        return;
      }
      if (process.env.NODE_ENV !== "production") {
        console.log(`\n[dev] Magic sign-in link:\n${url}\n`);
        return;
      }
      throw new Error("EMAIL_SERVER is not configured");
    },
  }),
];

// With email off the provider is not registered at all, so no path sends a link.
const providers: Provider[] = emailEnabled ? emailProvider : [];

// Linking by email is safe here: every sign-in passes the allowlist and Google must
// report the email as verified (see the signIn callback).
if (googleEnabled) providers.push(Google({ allowDangerousEmailAccountLinking: true }));

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(db),
  session: { strategy: "database" },
  providers,
  pages: { signIn: "/signin", verifyRequest: "/signin/check-email", error: "/signin" },
  callbacks: {
    signIn({ user, account, profile }) {
      if (account?.provider === "google" && profile?.email_verified !== true) return false;
      return isAllowedInstructor(user.email);
    },
    session({ session, user }) {
      session.user.id = user.id;
      return session;
    },
  },
});

/**
 * Returns the signed-in instructor's ID and email, or null.
 * Rechecks the allowlist on every call, so removing an email revokes access at once.
 */
export async function currentInstructor() {
  // Sessions exist only at request time. This keeps the lookup out of the prerendered shell.
  await connection();
  const session = await auth();
  if (!session?.user?.id || !isAllowedInstructor(session.user.email)) return null;
  return { id: session.user.id, email: session.user.email!, name: session.user.name ?? null };
}
