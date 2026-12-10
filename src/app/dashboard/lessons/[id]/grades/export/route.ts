import type { NextRequest } from "next/server";
import { currentInstructor } from "@/auth";
import { attemptsCsv, canvasCsv } from "@/lib/gradebook/csv";
import { getGradebook } from "@/server/gradebook";

/** CSV downloads for the gradebook: ?format=attempts (every attempt) or ?format=canvas. */
export async function GET(request: NextRequest, ctx: RouteContext<"/dashboard/lessons/[id]/grades/export">) {
  const instructor = await currentInstructor();
  if (!instructor) return new Response("Sign in first.", { status: 401 });
  const { id } = await ctx.params;
  const gradebook = await getGradebook(instructor, id);
  if (!gradebook) return new Response("Not found.", { status: 404 });

  const canvas = request.nextUrl.searchParams.get("format") === "canvas";
  const slug =
    gradebook.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "lesson";
  // The byte order mark makes Excel read accents correctly. Canvas import files go without it.
  const body = canvas ? canvasCsv(gradebook) : `﻿${attemptsCsv(gradebook)}`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}-${canvas ? "canvas-import" : "attempts"}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
