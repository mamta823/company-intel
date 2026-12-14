import "server-only";
import { clean, fetchJson } from "@/lib/http";
import { emptyFields, type SourceDataset } from "@/lib/types";

const SERP_URL = "https://serpapi.com/search.json";

interface SerpResponse {
  knowledge_graph?: Record<string, unknown> & {
    title?: string;
    type?: string;
    description?: string;
    address?: string;
    headquarters?: string;
    phone?: string;
    ceo?: string;
    website?: string;
  };
  answer_box?: { answer?: string; snippet?: string; title?: string };
  organic_results?: { title?: string; link?: string; snippet?: string }[];
  search_metadata?: { google_url?: string };
  error?: string;
}

async function search(apiKey: string, q: string) {
  const params = new URLSearchParams({ engine: "google", q, api_key: apiKey, num: "10", hl: "en" });
  const res = await fetchJson<SerpResponse>("SerpAPI", `${SERP_URL}?${params}`);
  if (res.error) throw new Error(`SerpAPI: ${res.error}`);
  return res;
}

const NAME = "([A-Z][a-zA-Z'’.-]+(?:\\s+[A-Z][a-zA-Z'’.-]+){1,3})";

/** Pulls a person's name out of "X is the CEO of…" / "CEO X" style text. */
export function extractPersonName(text: string, role: "ceo" | "cto"): string | null {
  const roleRe = role === "ceo" ? "(?:CEO|Chief Executive Officer|Managing Director)" : "(?:CTO|Chief Technology Officer)";
  const patterns = [
    new RegExp(`${NAME}\\s*[,–—-]?\\s*(?:is\\s+(?:the\\s+)?)?(?:Founder\\s*(?:&|and)\\s*)?${roleRe}`),
    new RegExp(`${roleRe}\\s*(?:&\\s*Founder\\s*)?[,:–—-]?\\s*(?:is\\s+)?${NAME}`),
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1] && !/^(The|Our|Company|Chief|Founder)\b/.test(m[1])) return m[1].trim();
  }
  return null;
}

function firstText(res: SerpResponse): string {
  return [
    res.answer_box?.answer,
    res.answer_box?.snippet,
    ...(res.organic_results ?? []).slice(0, 5).map((r) => `${r.title ?? ""}. ${r.snippet ?? ""}`),
  ]
    .filter(Boolean)
    .join(" \n ");
}

/**
 * Step 5: no LinkedIn URL → Google Search via SerpAPI.
 * Three searches: the company itself (knowledge graph), its CEO, and its CTO.
 */
export async function searchWithSerpApi(
  apiKey: string,
  opts: { domain: string; companyName?: string | null },
): Promise<{ dataset: SourceDataset; warnings: string[] }> {
  const warnings: string[] = [];
  const fields = emptyFields();
  const sources: string[] = [];
  const who = opts.companyName ? `"${opts.companyName}"` : opts.domain;

  const [main, ceo, cto] = await Promise.allSettled([
    search(apiKey, `${who} ${opts.domain} company`),
    search(apiKey, `${who} CEO`),
    search(apiKey, `${who} CTO`),
  ]);

  if (main.status === "fulfilled") {
    const kg = main.value.knowledge_graph;
    if (kg) {
      fields.company_name = clean(kg.title);
      fields.company_working = clean(kg.description) ?? clean(kg.type);
      fields.address = clean(kg.headquarters) ?? clean(kg.address);
      fields.phone = clean(kg.phone);
      fields.ceo = clean(kg.ceo);
    }
    const text = firstText(main.value);
    const email = text.match(new RegExp(`[A-Z0-9._%+-]+@${opts.domain.replace(/\./g, "\\.")}`, "i"));
    if (email) fields.email = email[0];
    if (!fields.company_name) {
      const hit = main.value.organic_results?.find((r) => r.link?.includes(opts.domain));
      fields.company_name = clean(hit?.title?.split(/\s[|–—-]\s/)[0]);
    }
    if (!fields.company_working) {
      const hit = main.value.organic_results?.find((r) => r.link?.includes(opts.domain));
      fields.company_working = clean(hit?.snippet);
    }
    if (main.value.search_metadata?.google_url) sources.push(main.value.search_metadata.google_url);
  } else {
    warnings.push(`SerpAPI company search failed: ${main.reason?.message ?? main.reason}`);
  }

  if (ceo.status === "fulfilled") {
    fields.ceo = fields.ceo ?? extractPersonName(firstText(ceo.value), "ceo");
    if (ceo.value.search_metadata?.google_url) sources.push(ceo.value.search_metadata.google_url);
  } else warnings.push(`SerpAPI CEO search failed: ${ceo.reason?.message ?? ceo.reason}`);

  if (cto.status === "fulfilled") {
    fields.cto = extractPersonName(firstText(cto.value), "cto");
    if (cto.value.search_metadata?.google_url) sources.push(cto.value.search_metadata.google_url);
  } else warnings.push(`SerpAPI CTO search failed: ${cto.reason?.message ?? cto.reason}`);

  warnings.push("CEO/CTO from Google results are parsed from search snippets — review them before saving.");
  return { dataset: { fields, source_urls: sources }, warnings };
}
