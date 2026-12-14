import { connection } from "next/server";
import { getAllCredits } from "@/lib/credits";

/** GET /api/credits → remaining Firecrawl, Crustdata and SerpAPI balances. Checking costs no credits. */
export async function GET() {
  // Balances change with every enrichment: always read them at request time, never at build time.
  await connection();
  return Response.json({ providers: await getAllCredits(), checked_at: new Date().toISOString() });
}
