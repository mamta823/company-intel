import "server-only";
import { clean, fetchJson, toDomain } from "@/lib/http";
import { emptyFields, FIELD_KEYS, type CompanyFields, type SourceDataset } from "@/lib/types";

const FIRECRAWL_URL = "https://api.firecrawl.dev/v2/scrape";

/** JSON schema Firecrawl fills in from each page. */
const EXTRACT_SCHEMA = {
  type: "object",
  properties: {
    company_name: { type: "string", description: "Official or commonly used company name" },
    ceo: { type: "string", description: "Full name of the CEO / Chief Executive Officer / Managing Director" },
    cto: { type: "string", description: "Full name of the CTO / Chief Technology Officer" },
    founder: { type: "string", description: "Full name(s) of the company founder(s) or co-founders, comma-separated" },
    founded: { type: "string", description: "Year the company was founded or established, four digits (e.g. 2015)" },
    company_working: {
      type: "string",
      description: "One short sentence: what the company does, its business activities and industry",
    },
    address: { type: "string", description: "Company or headquarters postal address" },
    email: { type: "string", description: "Official company contact email address" },
    phone: { type: "string", description: "Official company phone number with country code if shown" },
    linkedin_url: { type: "string", description: "LinkedIn company page URL (linkedin.com/company/...)" },
  },
};

const EXTRACT_PROMPT =
  "Extract company details exactly as shown on this page. Leave a field empty if it is not on the page. Do not guess.";

/** Pages most likely to hold leadership and contact details. */
const USEFUL_PAGE = /\/(about|about-us|company|contact|contact-us|team|our-team|leadership|management|who-we-are)(\/|$|\?)/i;
const MAX_EXTRA_PAGES = 3;

interface FirecrawlResponse {
  success?: boolean;
  data?: {
    json?: Record<string, unknown>;
    links?: string[];
    metadata?: { sourceURL?: string; url?: string };
  };
  error?: string;
}

async function scrape(apiKey: string, url: string, withLinks: boolean) {
  const formats: unknown[] = [{ type: "json", schema: EXTRACT_SCHEMA, prompt: EXTRACT_PROMPT }];
  if (withLinks) formats.push("links");
  const res = await fetchJson<FirecrawlResponse>("Firecrawl", FIRECRAWL_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, formats, onlyMainContent: false }),
  }, 60_000);
  if (res.success === false) throw new Error(`Firecrawl: ${res.error ?? "scrape failed"} (${url})`);
  return { url, json: res.data?.json ?? {}, links: res.data?.links ?? [] };
}

export function findLinkedInCompanyUrl(candidates: (string | null | undefined)[]): string | null {
  for (const c of candidates) {
    if (!c) continue;
    const m = c.match(/https?:\/\/([a-z]{2,3}\.)?(www\.)?linkedin\.com\/company\/[^/?#\s"']+/i);
    if (m) return m[0].replace(/^http:/i, "https:");
  }
  return null;
}

export interface WebsiteScanResult {
  dataset: SourceDataset;
  linkedinUrl: string | null;
  pagesScanned: string[];
  warnings: string[];
}

/**
 * Step 2 + 3 of the workflow: scan the homepage plus up to three About/Contact/Team
 * pages, extract the company fields and look for a LinkedIn company URL.
 */
export async function scanWebsite(apiKey: string, inputUrl: string): Promise<WebsiteScanResult> {
  const warnings: string[] = [];
  const home = await scrape(apiKey, inputUrl, true);

  const domain = toDomain(inputUrl);
  const extraPages = Array.from(
    new Set(
      home.links.filter((l) => {
        try {
          return toDomain(l) === domain && USEFUL_PAGE.test(new URL(l).pathname) && l !== inputUrl;
        } catch {
          return false;
        }
      }),
    ),
  ).slice(0, MAX_EXTRA_PAGES);

  const extras = await Promise.allSettled(extraPages.map((p) => scrape(apiKey, p, false)));
  const pages = [home];
  extras.forEach((r, i) => {
    if (r.status === "fulfilled") pages.push(r.value);
    else warnings.push(`Could not scan ${extraPages[i]}: ${String(r.reason?.message ?? r.reason)}`);
  });

  // Merge: first non-empty value wins, homepage first, then About/Contact/Team pages.
  const fields: CompanyFields = emptyFields();
  const usedUrls = new Set<string>();
  for (const page of pages) {
    for (const key of FIELD_KEYS) {
      if (fields[key]) continue;
      const v = clean(page.json[key]);
      if (v) {
        fields[key] = v;
        usedUrls.add(page.url);
      }
    }
  }

  // Fallbacks from raw links when the model missed them.
  const allLinks = pages.flatMap((p) => p.links);
  if (!fields.email) {
    const mail = allLinks.find((l) => l.toLowerCase().startsWith("mailto:"));
    if (mail) fields.email = decodeURIComponent(mail.slice(7).split("?")[0]);
  }
  if (!fields.phone) {
    const tel = allLinks.find((l) => l.toLowerCase().startsWith("tel:"));
    if (tel) fields.phone = decodeURIComponent(tel.slice(4));
  }

  const linkedinUrl = findLinkedInCompanyUrl([
    ...allLinks,
    ...pages.map((p) => clean(p.json.linkedin_url)),
  ]);

  return {
    dataset: { fields, source_urls: usedUrls.size ? [...usedUrls] : [inputUrl] },
    linkedinUrl,
    pagesScanned: pages.map((p) => p.url),
    warnings,
  };
}
