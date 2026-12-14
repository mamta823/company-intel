import "server-only";
import { getEnv } from "@/lib/env";
import { fetchJson } from "@/lib/http";

/** Remaining balance for one provider. None of these balance checks costs credits. */
export interface ProviderCredits {
  provider: "firecrawl" | "crustdata" | "serpapi" | "claude" | "chatgpt";
  label: string;
  /** What one unit is: "credits" or "searches". */
  unit: string;
  plan: string | null;
  remaining: number | null;
  /** Total for the current period / grant, when the provider reports it. */
  limit: number | null;
  /** When the balance refills (monthly plans). */
  resets_at: string | null;
  /** When the current credits expire without refilling (one-time grants). */
  expires_at: string | null;
  error?: string;
  /** Shown instead of a balance when the provider has no balance API. */
  note?: string;
  link?: string;
}

const CRUSTDATA_VERSION = "2025-11-01";

async function firecrawl(key: string): Promise<ProviderCredits> {
  // https://docs.firecrawl.dev — GET /v2/team/credit-usage
  const res = await fetchJson<{
    data?: { remainingCredits?: number; planCredits?: number; billingPeriodEnd?: string };
  }>("Firecrawl credits", "https://api.firecrawl.dev/v2/team/credit-usage", {
    headers: { Authorization: `Bearer ${key}` },
  });
  const d = res.data ?? {};
  return {
    provider: "firecrawl",
    label: "Firecrawl",
    unit: "credits",
    plan: d.planCredits ? `${d.planCredits.toLocaleString("en-US")} / month` : null,
    remaining: d.remainingCredits ?? null,
    limit: d.planCredits ?? null,
    resets_at: d.billingPeriodEnd ?? null,
    expires_at: null,
  };
}

async function crustdata(key: string): Promise<ProviderCredits> {
  // https://docs.crustdata.com/general/credits — GET /account/credits
  const res = await fetchJson<{
    account?: {
      credits?: number;
      recurring_credits?: number;
      recurring_credits_refresh_date?: string | null;
      credit_topups?: { granted_credits?: number; remaining_credits?: number; expires_at?: string | null }[];
    };
  }>("Crustdata credits", "https://api.crustdata.com/account/credits", {
    headers: { Authorization: `Bearer ${key}`, "x-api-version": CRUSTDATA_VERSION },
  });
  const a = res.account ?? {};
  const topups = (a.credit_topups ?? []).filter((t) => (t.remaining_credits ?? 0) > 0);
  const granted = topups.reduce((n, t) => n + (t.granted_credits ?? 0), 0) + (a.recurring_credits ?? 0);
  const expiries = topups.map((t) => t.expires_at).filter((e): e is string => !!e).sort();
  return {
    provider: "crustdata",
    label: "Crustdata",
    unit: "credits",
    plan: a.recurring_credits ? "Recurring plan" : topups.length ? "Credit grant" : null,
    remaining: a.credits ?? null,
    limit: granted || null,
    resets_at: a.recurring_credits_refresh_date ?? null,
    expires_at: expiries[0] ?? null,
  };
}

async function serpapi(key: string): Promise<ProviderCredits> {
  // https://serpapi.com/account-api — free, does not count as a search
  const res = await fetchJson<{
    plan_name?: string;
    searches_per_month?: number;
    total_searches_left?: number;
    plan_renewal_date?: string;
  }>("SerpAPI account", `https://serpapi.com/account.json?${new URLSearchParams({ api_key: key })}`);
  return {
    provider: "serpapi",
    label: "SerpAPI",
    unit: "searches",
    plan: res.plan_name ?? null,
    remaining: res.total_searches_left ?? null,
    limit: res.searches_per_month ?? null,
    resets_at: res.plan_renewal_date ?? null,
    expires_at: null,
  };
}

const EMPTY = (provider: ProviderCredits["provider"], label: string, unit: string, error: string): ProviderCredits => ({
  provider, label, unit, plan: null, remaining: null, limit: null, resets_at: null, expires_at: null, error,
});

/** Looks up all three balances in parallel; one failing doesn't hide the others. */
export async function getAllCredits(): Promise<ProviderCredits[]> {
  const env = getEnv();
  const jobs: [ProviderCredits["provider"], string, string, string, (k: string) => Promise<ProviderCredits>][] = [
    ["firecrawl", "Firecrawl", "credits", env.firecrawlKey, firecrawl],
    ["crustdata", "Crustdata", "credits", env.crustdataKey, crustdata],
    ["serpapi", "SerpAPI", "searches", env.serpApiKey, serpapi],
  ];
  // Anthropic has no balance endpoint for regular API keys: point to the Console instead.
  const claude: ProviderCredits = {
    ...EMPTY("claude", "Claude", "USD", ""),
    error: undefined,
    plan: env.anthropicKey ? "Pay as you go" : null,
    ...(env.anthropicKey
      ? { note: "Billed per use (≈ cost shown in Notes after each Claude run).", link: "https://console.anthropic.com/settings/billing" }
      : { error: "API key not set" }),
  };
  const balances = await Promise.all(
    jobs.map(async ([id, label, unit, key, fn]) => {
      if (!key) return EMPTY(id, label, unit, "API key not set");
      try {
        return await fn(key);
      } catch (err) {
        return EMPTY(id, label, unit, (err as Error).message);
      }
    }),
  );
  // OpenAI has no balance endpoint for project API keys either.
  const chatgpt: ProviderCredits = {
    ...EMPTY("chatgpt", "ChatGPT (OpenAI)", "USD", ""),
    error: undefined,
    plan: env.openaiKey ? "Pay as you go" : null,
    ...(env.openaiKey
      ? { note: "Billed per use (≈ cost shown in Notes after each ChatGPT run).", link: "https://platform.openai.com/settings/organization/billing" }
      : { error: "API key not set" }),
  };
  return [...balances, claude, chatgpt];
}
