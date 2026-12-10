import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { CanvasConnect } from "@/components/canvas/canvas-connect";
import { SiteHeader } from "@/components/site-header";
import { getCanvasStatus } from "@/server/canvas";

export const metadata: Metadata = { title: "Canvas connection" };

async function Connection() {
  const instructor = await currentInstructor();
  if (!instructor) redirect("/signin");
  const status = await getCanvasStatus(instructor);
  return (
    <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-10">
      <Link href="/dashboard" className="text-sm underline underline-offset-4">
        Back to the dashboard
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight">Canvas connection</h1>
      <p className="max-w-2xl text-sm">
        With a Canvas access token, Switchback places a lesson or Trail in your course as a page, adds a
        gradebook column when you want one and sends scores to the column. No Canvas admin is needed.
      </p>
      <CanvasConnect status={status} />
    </main>
  );
}

export default function CanvasPage() {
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
