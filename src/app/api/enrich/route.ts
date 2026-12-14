import { z } from "zod";
import { compareDatasets } from "@/lib/compare";
import { getEnv, missingKeys } from "@/lib/env";
import { toDomain, withCallLog } from "@/lib/http";
import { MOCK_EXTERNAL, MOCK_WEBSITE } from "@/lib/mock";
import { enrichWithApollo } from "@/lib/providers/apollo";
import { scanWebsite } from "@/lib/providers/firecrawl";
import { searchWithSerpApi } from "@/lib/providers/serpapi";
import { emptyFields, type EnrichmentResult, type ExternalSourceType, type SourceDataset } from "@/lib/types";

// Crawling several pages + external lookups can take a while.
export const maxDuration = 120;

const Body = z.object({
  url: z
    .string()
    .trim()
    .min(1, "Enter a website URL")
    .transform((v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`))
    .pipe(z.url({ protocol: /^https?$/, message: "Enter a valid website URL" })),
});

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON: { \"url\": \"...\" }" }, { status: 400 });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid URL" }, { status: 400 });
  }

  const { value, calls } = await withCallLog(() => enrich(parsed.data.url));
  return Response.json({ ...value.body, api_calls: calls }, { status: value.status });
}

type Outcome = { status: number; body: Omit<EnrichmentResult, "api_calls"> | { error: string } };

const fail = (status: number, error: string): Outcome => ({ status, body: { error } });

async function enrich(inputUrl: string): Promise<Outcome> {
  const env = getEnv();
  const checkedAt = new Date().toISOString();

  // ---- Mock mode: test the UI without API keys ----
  if (env.useMock) {
    const { fields, comparison } = compareDatasets(MOCK_WEBSITE, MOCK_EXTERNAL);
    const result: Omit<EnrichmentResult, "api_calls"> = {
      input_url: inputUrl,
      website: { fields: MOCK_WEBSITE, source_urls: [inputUrl] },
      external: { fields: MOCK_EXTERNAL, source_urls: ["https://www.linkedin.com/company/example"] },
      linkedin_url: "https://www.linkedin.com/company/example",
      external_source_type: "apollo",
      fields,
      comparison,
      warnings: ["Mock mode is on (USE_MOCK_DATA=true). These are sample values, not real API results."],
      checked_at: checkedAt,
      mock: true,
    };
    return { status: 200, body: result };
  }

  const missing = missingKeys(env);
  if (!env.firecrawlKey) {
    return fail(500, `Missing ${missing.join(", ")} in .env. Add the keys, or set USE_MOCK_DATA=true, then restart npm run dev.`);
  }

  const warnings: string[] = [];
  const domain = toDomain(inputUrl);

  // Steps 1–3: Firecrawl scans the site, extracts the seven fields, finds LinkedIn.
  let scan;
  try {
    scan = await scanWebsite(env.firecrawlKey, inputUrl);
  } catch (err) {
    return fail(502, `Website scan failed. ${(err as Error).message}`);
  }
  warnings.push(...scan.warnings);

  // Steps 4–5: Apollo if LinkedIn URL found, otherwise SerpAPI.
  let external: SourceDataset = { fields: emptyFields(), source_urls: [] };
  let sourceType: ExternalSourceType = scan.linkedinUrl ? "apollo" : "serpapi";
  try {
    if (scan.linkedinUrl) {
      if (!env.apolloKey) throw new Error("APOLLO_API_KEY is missing in .env");
      const r = await enrichWithApollo(env.apolloKey, {
        linkedinUrl: scan.linkedinUrl,
        domain,
        companyName: scan.dataset.fields.company_name,
      });
      external = r.dataset;
      warnings.push(...r.warnings);
    } else {
      sourceType = "serpapi";
      if (!env.serpApiKey) throw new Error("SERPAPI_API_KEY is missing in .env");
      const r = await searchWithSerpApi(env.serpApiKey, { domain, companyName: scan.dataset.fields.company_name });
      external = r.dataset;
      warnings.push(...r.warnings);
    }
  } catch (err) {
    warnings.push(`External lookup failed: ${(err as Error).message}`);
  }

  // Steps 6–7: compare and score.
  const { fields, comparison } = compareDatasets(scan.dataset.fields, external.fields);

  const result: Omit<EnrichmentResult, "api_calls"> = {
    input_url: inputUrl,
    website: scan.dataset,
    external,
    linkedin_url: scan.linkedinUrl,
    external_source_type: sourceType,
    fields,
    comparison,
    warnings,
    checked_at: checkedAt,
    mock: false,
  };
  return { status: 200, body: result };
}
