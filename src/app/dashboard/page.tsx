import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { TrailsSection } from "@/components/dashboard/trails-section";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { dashboardData } from "@/server/editor";
import { dashboardTrails } from "@/server/trails";
import { signOutAction } from "../signin/actions";

export const metadata: Metadata = { title: "Dashboard" };

async function Dashboard() {
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");
  const [data, trails] = await Promise.all([dashboardData(instructor), dashboardTrails(instructor)]);

  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-10">
      <p className="text-sm text-muted-foreground">Signed in as {instructor.email}</p>
      <h1 className="text-3xl font-semibold tracking-tight">Your lessons</h1>
      <DashboardView data={data} />
      <TrailsSection trails={trails} />
    </main>
  );
}

export default function DashboardPage() {
  return (
    <>
      <SiteHeader>
        <Link href="/dashboard/canvas" className="font-medium underline underline-offset-4">
          Canvas connection
        </Link>
        <Link href="/dashboard/lti" className="font-medium underline underline-offset-4">
          LTI connection
        </Link>
        <Link href="/dashboard/data" className="font-medium underline underline-offset-4">
          Data and backup
        </Link>
        <form action={signOutAction}>
          <Button type="submit" variant="outline" size="sm">
            Sign out
          </Button>
        </form>
      </SiteHeader>
      <Suspense
        fallback={
          <main id="main" className="p-8 text-muted-foreground">
            <p role="status">Loading your lessons…</p>
          </main>
        }
      >
        <Dashboard />
      </Suspense>
    </>
  );
}
