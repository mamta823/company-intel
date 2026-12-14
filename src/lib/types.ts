export const FIELD_KEYS = [
  "company_name",
  "ceo",
  "cto",
  "founder",
  "founded",
  "company_working",
  "address",
  "email",
  "phone",
] as const;

export type FieldKey = (typeof FIELD_KEYS)[number];

export const FIELD_LABELS: Record<FieldKey, string> = {
  company_name: "Company name",
  ceo: "CEO",
  cto: "CTO",
  founder: "Founder",
  founded: "Founded",
  company_working: "Company working",
  address: "Address",
  email: "Email",
  phone: "Phone",
};

/** The compared fields, each possibly missing. */
export type CompanyFields = Record<FieldKey, string | null>;

export type FieldStatus = "match" | "mismatch" | "review" | "not_available";

/** manual = Firecrawl + Crustdata/SerpAPI; claude / chatgpt = that AI reads the site and searches the web. */
export type CrawlMethod = "manual" | "claude" | "chatgpt";

export const CRAWL_METHODS = ["manual", "claude", "chatgpt"] as const satisfies readonly CrawlMethod[];

export type ExternalSourceType = "crustdata" | "serpapi" | "claude" | "chatgpt";

export interface SourceDataset {
  fields: CompanyFields;
  /** Pages or API URLs the values came from. */
  source_urls: string[];
}

export interface FieldComparison {
  key: FieldKey;
  label: string;
  website: string | null;
  external: string | null;
  status: FieldStatus;
}

export interface ComparisonSummary {
  matching_fields: number;
  mismatching_fields: number;
  review_fields: number;
  unavailable_fields: number;
  comparable_fields: number;
  /** null when no field can be compared (show N/A, not 0/10). */
  score: number | null;
  rating_out_of: 10;
}

/** One server-side call to an external provider (keys removed). */
export interface ApiCall {
  provider: string;
  method: string;
  url: string;
  status: number | null;
  ok: boolean;
  duration_ms: number;
  error?: string;
}

export interface EnrichmentResult {
  input_url: string;
  website: SourceDataset;
  external: SourceDataset;
  linkedin_url: string | null;
  external_source_type: ExternalSourceType;
  /** Which crawling method produced this result. */
  method: CrawlMethod;
  fields: FieldComparison[];
  comparison: ComparisonSummary;
  /** Non-fatal problems, e.g. one provider failed. */
  warnings: string[];
  checked_at: string;
  mock: boolean;
  /** Every external API call the server made for this request. */
  api_calls: ApiCall[];
}

export function emptyFields(): CompanyFields {
  return {
    company_name: null,
    ceo: null,
    cto: null,
    founder: null,
    founded: null,
    company_working: null,
    address: null,
    email: null,
    phone: null,
  };
}
