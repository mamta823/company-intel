import "server-only";
import { clean, fetchJson } from "@/lib/http";
import { emptyFields, type SourceDataset } from "@/lib/types";

const BASE = "https://api.apollo.io/api/v1";

interface ApolloOrg {
  name?: string;
  website_url?: string;
  linkedin_url?: string;
  primary_domain?: string;
  industry?: string;
  short_description?: string;
  keywords?: string[];
  raw_address?: string;
  street_address?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country?: string;
  phone?: string;
  primary_phone?: { number?: string; sanitized_number?: string };
}

interface ApolloPerson {
  name?: string;
  first_name?: string;
  last_name?: string;
  last_name_obfuscated?: string;
  title?: string;
}

function headers(apiKey: string) {
  return {
    "x-api-key": apiKey,
    "Content-Type": "application/json",
    "Cache-Control": "no-cache",
    Accept: "application/json",
  };
}

function personName(p: ApolloPerson): string | null {
  if (p.name) return clean(p.name);
  const last = p.last_name || p.last_name_obfuscated;
  return clean([p.first_name, last].filter(Boolean).join(" "));
}

const CEO_TITLE = /\b(ceo|chief executive|managing director)\b/i;
const CTO_TITLE = /\b(cto|chief technology|chief technical)\b/i;

function buildAddress(o: ApolloOrg): string | null {
  if (o.raw_address) return clean(o.raw_address);
  const parts = [o.street_address, o.city, o.state, o.postal_code, o.country].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

function buildWorking(o: ApolloOrg): string | null {
  const desc = clean(o.short_description);
  if (desc) {
    // Keep it to the first sentence so the comparison is fair against a one-line website summary.
    const first = desc.split(/(?<=[.!?])\s/)[0];
    return o.industry ? `${o.industry}: ${first}` : first;
  }
  return clean(o.industry);
}

/**
 * Step 4: LinkedIn URL found → Apollo organization enrichment + people search for CEO/CTO.
 * Apollo does not return a general company email, so email usually stays Not Available.
 */
export async function enrichWithApollo(
  apiKey: string,
  opts: { linkedinUrl: string; domain: string; companyName?: string | null },
): Promise<{ dataset: SourceDataset; warnings: string[] }> {
  const warnings: string[] = [];
  const fields = emptyFields();
  const sources: string[] = [];

  const q = new URLSearchParams({ domain: opts.domain });
  if (opts.companyName) q.set("name", opts.companyName);
  const orgRes = await fetchJson<{ organization?: ApolloOrg }>(
    "Apollo organization enrich",
    `${BASE}/organizations/enrich?${q}`,
    { method: "GET", headers: headers(apiKey) },
  );
  const org = orgRes.organization;
  if (org) {
    fields.company_name = clean(org.name);
    fields.company_working = buildWorking(org);
    fields.address = buildAddress(org);
    fields.phone = clean(org.primary_phone?.number) ?? clean(org.phone) ?? clean(org.primary_phone?.sanitized_number);
    sources.push(org.linkedin_url || opts.linkedinUrl);
  } else {
    warnings.push("Apollo did not find this organization by domain.");
  }

  try {
    const people = await fetchJson<{ people?: ApolloPerson[] }>(
      "Apollo people search",
      `${BASE}/mixed_people/api_search`,
      {
        method: "POST",
        headers: headers(apiKey),
        body: JSON.stringify({
          q_organization_domains_list: [opts.domain],
          person_titles: ["CEO", "Chief Executive Officer", "Managing Director", "CTO", "Chief Technology Officer"],
          include_similar_titles: true,
          page: 1,
          per_page: 25,
        }),
      },
    );
    const list = people.people ?? [];
    const ceo = list.find((p) => p.title && CEO_TITLE.test(p.title));
    const cto = list.find((p) => p.title && CTO_TITLE.test(p.title));
    if (ceo) fields.ceo = personName(ceo);
    if (cto) fields.cto = personName(cto);
    if (list.length) sources.push("https://app.apollo.io/ (people search)");
  } catch (err) {
    warnings.push(`Apollo people search failed: ${(err as Error).message}`);
  }

  return { dataset: { fields, source_urls: sources }, warnings };
}
