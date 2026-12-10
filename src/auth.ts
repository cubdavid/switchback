import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import NextAuth from "next-auth";
import type { Provider } from "next-auth/providers";
import Google from "next-auth/providers/google";
import Nodemailer from "next-auth/providers/nodemailer";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { createTransport } from "nodemailer";
import { db } from "@/lib/db";
import { isAllowedInstructor } from "@/lib/instructors";

export const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

const providers: Provider[] = [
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
      if (process.env.MAGIC_LINK_FILE) {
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

if (googleEnabled) providers.push(Google);

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(db),
  session: { strategy: "database" },
  providers,
  pages: { signIn: "/signin", verifyRequest: "/signin/check-email", error: "/signin" },
  callbacks: {
    signIn({ user }) {
      return isAllowedInstructor(user.email);
    },
    session({ session, user }) {
      session.user.id = user.id;
      return session;
    },
  },
});

/** Returns the signed-in instructor's ID and email, or null. */
export async function currentInstructor() {
  const session = await auth();
  if (!session?.user?.id || !session.user.email) return null;
  return { id: session.user.id, email: session.user.email, name: session.user.name ?? null };
}
