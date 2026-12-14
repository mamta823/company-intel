import { z } from "zod";
import { compareDatasets } from "@/lib/compare";
import { getEnv, missingKeys } from "@/lib/env";
import { toDomain, withCallLog } from "@/lib/http";
import { MOCK_EXTERNAL, MOCK_WEBSITE } from "@/lib/mock";
import { enrichWithClaude } from "@/lib/providers/claude";
import { enrichWithCrustdata } from "@/lib/providers/crustdata";
import { enrichWithChatGpt } from "@/lib/providers/openai";
import { scanWebsite } from "@/lib/providers/firecrawl";
import { searchWithSerpApi } from "@/lib/providers/serpapi";
import { CRAWL_METHODS, emptyFields, type CrawlMethod, type EnrichmentResult, type ExternalSourceType, type SourceDataset } from "@/lib/types";

// Crawling several pages + external lookups can take a while.
// Crawling several pages + external lookups can take a while; the Claude method needs the most.
export const maxDuration = 300;

const Body = z.object({
  url: z
    .string()
    .trim()
    .min(1, "Enter a website URL")
    .transform((v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`))
    .pipe(z.url({ protocol: /^https?$/, message: "Enter a valid website URL" })),
  method: z.enum(CRAWL_METHODS).default("manual"),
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

  const { value, calls } = await withCallLog(() => enrich(parsed.data.url, parsed.data.method));
  return Response.json({ ...value.body, api_calls: calls }, { status: value.status });
}

type Outcome = { status: number; body: Omit<EnrichmentResult, "api_calls"> | { error: string } };

const fail = (status: number, error: string): Outcome => ({ status, body: { error } });

async function enrich(inputUrl: string, method: CrawlMethod): Promise<Outcome> {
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
      external_source_type: "crustdata",
      fields,
      comparison,
      warnings: ["Mock mode is on (USE_MOCK_DATA=true). These are sample values, not real API results."],
      checked_at: checkedAt,
      mock: true,
      method,
    };
    return { status: 200, body: result };
  }

  // ---- AI methods: Claude or ChatGPT reads the website and searches the web; no Firecrawl/Crustdata/SerpAPI ----
  if (method === "claude" || method === "chatgpt") {
    const key = method === "claude" ? env.anthropicKey : env.openaiKey;
    if (!key) {
      const name = method === "claude" ? "ANTHROPIC_API_KEY (Claude)" : "OPENAI_API_KEY (ChatGPT)";
      return fail(500, `Missing ${name} in .env. Add the key, then restart npm run dev.`);
    }
    const target = { url: inputUrl, domain: toDomain(inputUrl) };
    let r;
    try {
      r = method === "claude"
        ? await enrichWithClaude(key, target)
        : await enrichWithChatGpt(key, { ...target, model: env.openaiModel });
    } catch (err) {
      return fail(502, (err as Error).message);
    }
    const { fields, comparison } = compareDatasets(r.website.fields, r.external.fields);
    const result: Omit<EnrichmentResult, "api_calls"> = {
      input_url: inputUrl,
      website: r.website,
      external: r.external,
      linkedin_url: r.linkedinUrl,
      external_source_type: method,
      fields,
      comparison,
      warnings: r.warnings,
      checked_at: checkedAt,
      mock: false,
      method,
    };
    return { status: 200, body: result };
  }

  const missing = missingKeys(env);
  if (!env.firecrawlKey) {
    return fail(500, `Missing ${missing.join(", ")} in .env. Add the keys, or set USE_MOCK_DATA=true, then restart npm run dev.`);
  }

  const warnings: string[] = [];
  const domain = toDomain(inputUrl);

  // Steps 1–3: Firecrawl scans the site, extracts the company fields, finds LinkedIn.
  let scan;
  try {
    scan = await scanWebsite(env.firecrawlKey, inputUrl);
  } catch (err) {
    return fail(502, `Website scan failed. ${(err as Error).message}`);
  }
  warnings.push(...scan.warnings);

  // Step 4: LinkedIn URL found → Crustdata.
  let external: SourceDataset | null = null;
  let sourceType: ExternalSourceType = "serpapi";
  if (scan.linkedinUrl) {
    if (!env.crustdataKey) {
      warnings.push("CRUSTDATA_API_KEY is missing, so Google Search (SerpAPI) was used instead.");
    } else {
      try {
        const r = await enrichWithCrustdata(env.crustdataKey, { linkedinUrl: scan.linkedinUrl, domain });
        if (r) {
          external = r.dataset;
          sourceType = "crustdata";
          warnings.push(...r.warnings);
        } else {
          warnings.push("Crustdata has no record for this company, so Google Search (SerpAPI) was used instead.");
        }
      } catch (err) {
        warnings.push(`Crustdata failed (${(err as Error).message}), so Google Search (SerpAPI) was used instead.`);
      }
    }
  }

  // Step 5: no LinkedIn URL, or Crustdata couldn't help → SerpAPI.
  if (!external) {
    try {
      if (!env.serpApiKey) throw new Error("SERPAPI_API_KEY is missing in .env");
      const r = await searchWithSerpApi(env.serpApiKey, { domain, companyName: scan.dataset.fields.company_name });
      external = r.dataset;
      warnings.push(...r.warnings);
    } catch (err) {
      warnings.push(`External lookup failed: ${(err as Error).message}`);
      external = { fields: emptyFields(), source_urls: [] };
    }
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
    method: "manual",
  };
  return { status: 200, body: result };
}
