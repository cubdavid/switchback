import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { LearnerRecords } from "@/components/data/learner-records";
import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Data and backup" };

async function DataPage() {
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");
  return (
    <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Data and backup</h1>

      <section aria-labelledby="backup-h" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <h2 id="backup-h" className="text-lg font-semibold">
          Download a backup
        </h2>
        <p className="text-sm text-muted-foreground">
          One file with your lessons, Trails, learners, answers, scores, discussion posts and class notes. The
          file holds student records, so keep it where your school allows them, for example your campus Box or
          OneDrive. Secrets such as your Canvas token are left out. Download one before the end of each term
          and before you delete anything.
        </p>
        {/* A plain link: the browser saves the file and the page stays put. */}
        <a
          href="/dashboard/backup"
          download
          className={`${buttonVariants({ variant: "default" })} self-start`}
          data-testid="backup-link"
        >
          Download a backup
        </a>
        <p className="text-sm text-muted-foreground">
          The file is a copy for your records. Putting a backup back into Switchback is not automatic.
        </p>
      </section>

      <LearnerRecords />

      <p className="text-sm">
        <Link href="/privacy" className="font-medium underline underline-offset-4">
          Read the privacy notice your students see
        </Link>
      </p>
    </main>
  );
}

export default function Page() {
  return (
    <>
      <SiteHeader>
        <Link href="/dashboard" className="font-medium underline underline-offset-4">
          Back to the dashboard
        </Link>
      </SiteHeader>
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading…</p>
          </main>
        }
      >
        <DataPage />
      </Suspense>
    </>
  );
}
