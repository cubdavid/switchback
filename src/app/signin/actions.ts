"use server";

import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { emailEnabled, googleEnabled, signIn, signOut } from "@/auth";
import { hit, hitByAddress } from "@/server/rate-limit";
import { isAllowedInstructor } from "@/lib/instructors";

export async function signInWithEmail(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect("/signin?error=InvalidEmail");
  if (!emailEnabled) redirect("/signin");
  const [byAddress, byEmail] = [await hitByAddress("signInAddress"), await hit("signInEmail", email)];
  if (!byAddress.ok || !byEmail.ok) redirect("/signin?error=TooMany");
  // Checked here as well as in the Auth.js callback so no email goes out to other addresses.
  // The visitor sees the same page either way, so the form does not reveal who is an instructor.
  if (!isAllowedInstructor(email)) redirect("/signin/check-email");
  try {
    await signIn("nodemailer", { email, redirectTo: "/dashboard" });
  } catch (error) {
    if (error instanceof AuthError) redirect(`/signin?error=${error.type}`);
    throw error; // Next.js redirect
  }
}

export async function signInWithGoogle() {
  if (!googleEnabled) redirect("/signin");
  try {
    await signIn("google", { redirectTo: "/dashboard" });
  } catch (error) {
    if (error instanceof AuthError) redirect(`/signin?error=${error.type}`);
    throw error; // Next.js redirect
  }
}

export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}
