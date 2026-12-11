import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { LtiSetup } from "@/components/lti/lti-setup";
import { SiteHeader } from "@/components/site-header";
import { getLtiStatus } from "@/server/lti";
import { requestOrigin } from "@/server/scorm-export";

export const metadata: Metadata = { title: "LTI connection" };

async function Connection() {
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");
  const [status, list] = await Promise.all([getLtiStatus(instructor), headers()]);
  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-10">
      <Link href="/dashboard" className="text-sm underline underline-offset-4">
        Back to the dashboard
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight">LTI connection</h1>
      <p className="max-w-2xl text-sm">
        LTI makes Switchback a tool inside your LMS. Students open a lesson or Trail from the course with no
        sign-in form, and scores go to the gradebook on their own. A Canvas admin installs the tool once.
        After that, you add lessons from the Canvas assignment screen.
      </p>
      <LtiSetup status={status} origin={requestOrigin(list)} signInEmail={instructor.email} />
    </main>
  );
}

export default function LtiPage() {
  return (
    <>
      <SiteHeader />
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading…</p>
          </main>
        }
      >
        <Connection />
      </Suspense>
    </>
  );
}
