import { connection } from "next/server";
import { toolJwks } from "@/server/lti";

/** Switchback's public keys. The LMS uses them to check Deep Linking answers and score requests. */
export async function GET() {
  await connection();
  return Response.json(await toolJwks(), { headers: { "Cache-Control": "public, max-age=300" } });
}
