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
    founded?: string;
    founder?: string;
    founders?: string;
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

const ORG_WORD =
  /\b(retail|group|ventures?|capital|partners|global|holdings|solutions|technologies|technology|labs|systems|software|media|consulting|agency|studio|bank|university|inc|ltd|llc|pty|limited|corp|company|international)\b/i;

type Role = "ceo" | "cto" | "founder";
const ROLE_RE: Record<Role, string> = {
  ceo: "(?:CEO|Chief Executive Officer|Managing Director)",
  cto: "(?:CTO|Chief Technology Officer)",
  founder: "(?:Co-?[Ff]ounder|Founder)",
};

/** "Founded in 2005" / "Est. 2005" / "established in 2005" → "2005". ("since 2005" is skipped: too often not the company.) */
export function extractFoundedYear(text: string): string | null {
  const m = text.match(/\b(?:[Ff]ounded|[Ee]stablished|[Ee]st\.)\s*(?:in\s+)?((?:1[6-9]|20)\d{2})\b/);
  return m?.[1] ?? null;
}

/** Pulls a person's name out of "X is the CEO of…" / "CEO X" style text. */
export function extractPersonName(text: string, role: Role): string | null {
  const roleRe = ROLE_RE[role];
  const patterns = [
    // "founded by Jane Smith" (founder only)
    ...(role === "founder" ? [new RegExp(`[Ff]ounded\\s+(?:in\\s+\\d{4}\\s+)?by\\s+${NAME}`)] : []),
    new RegExp(`${NAME}\\s*[,–—-]?\\s*(?:is\\s+(?:the\\s+)?)?(?:Founder\\s*(?:&|and)\\s*)?${roleRe}`),
    new RegExp(`${roleRe}\\s*(?:&\\s*Founder\\s*)?[,:–—-]?\\s*(?:is\\s+)?${NAME}`),
  ];
  for (const re of patterns) {
    const m = text.match(re);
    const name = m?.[1]?.trim();
    if (!name || /^(The|Our|Company|Chief|Founder)\b/.test(name)) continue;
    // "Amplitude. Moderated" is two sentences, not a name: only initials may end with a period.
    if (name.split(/\s+/).some((w) => w.length > 2 && w.endsWith("."))) continue;
    // "CTO, Global Smart Retail" names a company, not a person.
    if (ORG_WORD.test(name)) continue;
    // "Founder & CEO Jane Smith" must not yield "CEO Jane Smith".
    if (/\b(CEO|CTO|COO|CFO|Founder|Co-?founder|Director|President|Chairman|Officer)\b/i.test(name)) continue;
    return name;
  }
  return null;
}

const LEGAL_SUFFIX = /[\s,]+(pty\.?|proprietary|pvt\.?|private|ltd\.?|limited|inc\.?|incorporated|llc|llp|plc|gmbh|corp\.?|corporation|co\.?)$/i;

/** "Brand Ventures Pty Ltd" → "Brand Ventures". */
export function shortName(name: string): string {
  let s = name.trim();
  while (LEGAL_SUFFIX.test(s)) s = s.replace(LEGAL_SUFFIX, "").trim();
  return s || name.trim();
}

type Organic = NonNullable<SerpResponse["organic_results"]>[number];

/** True for pages on the company's own site, which can't independently confirm it. */
function isOwnSite(link: string | undefined, domain: string): boolean {
  if (!link) return false;
  try {
    const host = new URL(link).hostname.toLowerCase();
    return host === domain || host.endsWith(`.${domain}`);
  } catch {
    return false;
  }
}

/** Results from other sites only (LinkedIn first), so Source B is independent of the website. */
function thirdParty(res: SerpResponse, domain: string): Organic[] {
  const list = (res.organic_results ?? []).filter((r) => !isOwnSite(r.link, domain));
  return [...list.filter((r) => r.link?.includes("linkedin.com/company")), ...list.filter((r) => !r.link?.includes("linkedin.com/company"))];
}

// Small words that can sit before a company name without being part of it ("at Brand Ventures").
const LEAD_INS = new Set(["at", "the", "of", "with", "from", "for", "and", "in", "by", "join", "joined", "meet", "about", "to"]);

/**
 * True if text names this company and not a longer, different one:
 * "CEO of Brand Ventures" counts, "Enlightened Brand Ventures" / "BIG Brand Ventures" don't.
 */
export function mentionsCompany(text: string, name: string): boolean {
  if (!name) return true;
  const lower = text.toLowerCase();
  const needle = name.toLowerCase();
  for (let i = lower.indexOf(needle); i !== -1; i = lower.indexOf(needle, i + 1)) {
    const prev = text.slice(0, i).match(/([A-Za-z][\w&'’-]*)\s+$/)?.[1];
    if (!prev || !/^[A-Z]/.test(prev) || LEAD_INS.has(prev.toLowerCase())) return true;
  }
  return false;
}

/** Text from answer box + third-party results that mention the company, one block per result. */
function mentioningTexts(res: SerpResponse, domain: string, name: string): string[] {
  return [
    [res.answer_box?.answer, res.answer_box?.snippet].filter(Boolean).join(". "),
    ...thirdParty(res, domain).map((r) => `${r.title ?? ""}. ${r.snippet ?? ""}`),
  ].filter((t) => t && mentionsCompany(t, name));
}

function findPerson(res: SerpResponse, domain: string, name: string, role: Role): string | null {
  for (const text of mentioningTexts(res, domain, name)) {
    const person = extractPersonName(text, role);
    if (person) return person;
  }
  return null;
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
  // Legal suffixes ("Pty Ltd", "Inc") make exact-phrase searches miss; search the short name.
  const short = opts.companyName ? shortName(opts.companyName) : "";
  const who = short ? `"${short}"` : opts.domain;

  const [main, ceo, cto] = await Promise.allSettled([
    // The domain alone reliably returns the company's own site, LinkedIn and directory listings.
    search(apiKey, opts.domain),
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
      fields.founder = clean(kg.founders) ?? clean(kg.founder);
      fields.founded = clean(kg.founded)?.match(/\b(1[6-9]|20)\d{2}\b/)?.[0] ?? null;
    }
    // Use other sites only: the company's own pages would just repeat Source A.
    const others = thirdParty(main.value, opts.domain);
    const text = others.map((r) => `${r.title ?? ""} ${r.snippet ?? ""}`).join(" \n ");
    const email = text.match(new RegExp(`[A-Z0-9._%+-]+@${opts.domain.replace(/\./g, "\\.")}`, "i"));
    if (email) fields.email = email[0];
    const hit = others[0];
    if (!fields.company_name) fields.company_name = clean(hit?.title?.split(/\s[|–—-]\s|:\s/)[0]);
    if (!fields.company_working) fields.company_working = clean(hit?.snippet);
    if (hit?.link) sources.push(hit.link);
    // Founded year / founder from other sites' text, only where it names this company.
    const about = mentioningTexts(main.value, opts.domain, short);
    if (!fields.founded) fields.founded = about.map(extractFoundedYear).find(Boolean) ?? null;
    if (!fields.founder) fields.founder = findPerson(main.value, opts.domain, short, "founder");
    if (main.value.search_metadata?.google_url) sources.push(main.value.search_metadata.google_url);
  } else {
    warnings.push(`SerpAPI company search failed: ${main.reason?.message ?? main.reason}`);
  }

  if (ceo.status === "fulfilled") {
    fields.ceo = fields.ceo ?? findPerson(ceo.value, opts.domain, short, "ceo");
    // "Founder & CEO Jane Smith" results often name the founder too.
    fields.founder = fields.founder ?? findPerson(ceo.value, opts.domain, short, "founder");
    if (ceo.value.search_metadata?.google_url) sources.push(ceo.value.search_metadata.google_url);
  } else warnings.push(`SerpAPI CEO search failed: ${ceo.reason?.message ?? ceo.reason}`);

  if (cto.status === "fulfilled") {
    fields.cto = findPerson(cto.value, opts.domain, short, "cto");
    if (cto.value.search_metadata?.google_url) sources.push(cto.value.search_metadata.google_url);
  } else warnings.push(`SerpAPI CTO search failed: ${cto.reason?.message ?? cto.reason}`);

  warnings.push("CEO, CTO and founder from Google results are parsed from search snippets — review them before saving.");
  return { dataset: { fields, source_urls: sources }, warnings };
}
