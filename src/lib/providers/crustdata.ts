import "server-only";
import { clean, fetchJson } from "@/lib/http";
import { emptyFields, type SourceDataset } from "@/lib/types";

// Company Enrich API: https://docs.crustdata.com/company-docs/enrichment/introduction
const ENRICH_URL = "https://api.crustdata.com/company/enrich";
// Pinned so a new Crustdata release can't change the response shape under us.
const API_VERSION = "2025-11-01";
// Cost is per matched company (2 credits), not per section, so ask for every section we read.
const FIELDS = ["basic_info", "locations", "taxonomy", "people", "funding"];

interface CrustPerson {
  name?: string;
  title?: string;
  current_title?: string;
  basic_profile?: { name?: string; current_title?: string; title?: string };
}

interface CrustCompany {
  basic_info?: {
    name?: string;
    description?: string;
    website?: string;
    professional_network_url?: string;
    phone_number?: string;
    contact_email?: string;
    year_founded?: number | string;
  };
  locations?: {
    headquarters?: string;
    street_address?: string;
    city?: string;
    state?: string;
    country?: string;
  };
  taxonomy?: {
    professional_network_industry?: string;
    professional_network_industries?: string[];
  };
  people?: {
    decision_makers?: CrustPerson[];
    cxos?: CrustPerson[];
    founders?: CrustPerson[];
  };
  funding?: { phone_number?: string; contact_email?: string };
}

type EnrichResponse = {
  matched_on?: string;
  matches?: { confidence_score?: number; company_data?: CrustCompany | null }[];
}[];

const CEO_TITLE = /\b(ceo|chief executive|managing director)\b/i;
const CTO_TITLE = /\b(cto|chief technology|chief technical)\b/i;

function personName(p: CrustPerson) {
  return clean(p.basic_profile?.name ?? p.name);
}

function personTitle(p: CrustPerson) {
  return p.basic_profile?.current_title ?? p.basic_profile?.title ?? p.current_title ?? p.title ?? "";
}

function findPerson(c: CrustCompany, re: RegExp): string | null {
  const people = [...(c.people?.cxos ?? []), ...(c.people?.decision_makers ?? []), ...(c.people?.founders ?? [])];
  const hit = people.find((p) => re.test(personTitle(p)));
  return hit ? personName(hit) : null;
}

function buildAddress(c: CrustCompany): string | null {
  const l = c.locations;
  if (!l) return null;
  const street = clean(l.street_address);
  if (street) {
    // street_address may already include the city; only append parts it lacks.
    const rest = [l.city, l.state, l.country].filter((p): p is string => !!p && !street.includes(p));
    return [street, ...rest].join(", ");
  }
  return clean(l.headquarters) ?? clean([l.city, l.state, l.country].filter(Boolean).join(", "));
}

function buildWorking(c: CrustCompany): string | null {
  const industry = clean(c.taxonomy?.professional_network_industry) ?? clean(c.taxonomy?.professional_network_industries?.[0]);
  const desc = clean(c.basic_info?.description);
  if (desc) {
    // First sentence only, so it compares fairly with the website's one-line summary.
    const first = desc.split(/(?<=[.!?])\s/)[0];
    return industry ? `${industry}: ${first}` : first;
  }
  return industry;
}

async function lookup(apiKey: string, body: Record<string, unknown>, label: string) {
  const res = await fetchJson<EnrichResponse>(`Crustdata (${label})`, ENRICH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "x-api-version": API_VERSION,
    },
    body: JSON.stringify({ ...body, fields: FIELDS }),
  });
  const matches = Array.isArray(res) ? (res[0]?.matches ?? []) : [];
  // Highest-confidence match that actually has data.
  return matches
    .filter((m) => m.company_data)
    .sort((a, b) => (b.confidence_score ?? 0) - (a.confidence_score ?? 0))[0]?.company_data ?? null;
}

/**
 * Step 4: LinkedIn URL found → Crustdata company enrichment.
 * Looks up by the LinkedIn company URL; if Crustdata has no match, tries the domain once.
 * Returns null when Crustdata has no record, so the caller can fall back to SerpAPI.
 * Unmatched lookups cost no credits.
 */
export async function enrichWithCrustdata(
  apiKey: string,
  opts: { linkedinUrl: string; domain: string },
): Promise<{ dataset: SourceDataset; warnings: string[] } | null> {
  const warnings: string[] = [];
  let company = await lookup(apiKey, { professional_network_profile_urls: [opts.linkedinUrl] }, "LinkedIn URL");
  if (!company) {
    company = await lookup(apiKey, { domains: [opts.domain], exact_match: true }, "domain");
    if (company) warnings.push("Crustdata had no match for the LinkedIn URL; matched by domain instead.");
  }
  if (!company) return null;

  const fields = emptyFields();
  const b = company.basic_info ?? {};
  fields.company_name = clean(b.name);
  fields.company_working = buildWorking(company);
  fields.address = buildAddress(company);
  fields.ceo = findPerson(company, CEO_TITLE);
  fields.cto = findPerson(company, CTO_TITLE);
  const founders = (company.people?.founders ?? []).map(personName).filter((n): n is string => !!n);
  fields.founder = founders.length ? [...new Set(founders)].join(", ") : null;
  fields.founded = b.year_founded ? String(b.year_founded) : null;
  fields.email = clean(b.contact_email) ?? clean(company.funding?.contact_email);
  fields.phone = clean(b.phone_number) ?? clean(company.funding?.phone_number);

  const sources = [b.professional_network_url || opts.linkedinUrl];
  if (b.website) sources.push(b.website);
  return { dataset: { fields, source_urls: sources }, warnings };
}
