import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = { title: "Check your email" };

export default function CheckEmailPage() {
  return (
    <>
      <SiteHeader />
      <main
        id="main"
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-3 px-4 py-12"
      >
        <h1 className="text-2xl font-semibold">Check your email</h1>
        <p className="text-muted-foreground">
          If this email is on the instructor list, a sign-in link is on the way. Open the link on this device
          to finish signing in. The link works once and expires in 24 hours.
        </p>
      </main>
    </>
  );
}
