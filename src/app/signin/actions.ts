"use server";

import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { googleEnabled, signIn, signOut } from "@/auth";
import { isAllowedInstructor } from "@/lib/instructors";

export async function signInWithEmail(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect("/signin?error=InvalidEmail");
  // Checked here as well as in the Auth.js callback so no email goes out to other addresses.
  if (!isAllowedInstructor(email)) redirect("/signin?error=AccessDenied");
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
