import type { NextRequest } from "next/server";
import { currentInstructor } from "@/auth";
import { trailCanvasCsv, trailCsv } from "@/lib/trail/grades";
import { getTrailGrades } from "@/server/trails";

/** CSV downloads for Trail grades: ?format=learners (one row per learner) or ?format=canvas. */
export async function GET(request: NextRequest, ctx: RouteContext<"/dashboard/trails/[id]/grades/export">) {
  const instructor = await currentInstructor();
  if (!instructor) return new Response("Sign in first.", { status: 401 });
  const { id } = await ctx.params;
  const grades = await getTrailGrades(instructor, id);
  if (!grades) return new Response("Not found.", { status: 404 });

  const canvas = request.nextUrl.searchParams.get("format") === "canvas";
  const slug =
    grades.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "trail";
  // The byte order mark makes Excel read accents correctly. Canvas import files go without it.
  const body = canvas ? trailCanvasCsv(grades) : `﻿${trailCsv(grades)}`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}-${canvas ? "canvas-import" : "trail-scores"}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
