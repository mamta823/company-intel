import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { clean, record } from "@/lib/http";
import {
  ASK_FOR_SUBMIT, costNote, externalPrompt, externalSystem, submitSchema, SUBMIT_TOOL_DESCRIPTION, SUBMIT_TOOL_NAME,
  toDataset, websitePrompt, WEBSITE_SYSTEM, type AiPrice, type AiUsage,
} from "@/lib/providers/ai-shared";
import { findLinkedInCompanyUrl } from "@/lib/providers/firecrawl";
import { emptyFields, type SourceDataset } from "@/lib/types";

// Claude crawling method: Claude reads the website (web fetch) and searches the web (web search)
// in place of Firecrawl, Crustdata and SerpAPI.
const MODEL = "claude-opus-5-5";
// Approximate list prices for the cost note (USD): Opus 5.5 per million tokens, web search per search.
const PRICE: AiPrice = { input: 4 / 1e6, output: 20 / 1e6, cachedInput: 0.2 / 1e6, search: 10 / 1000 };
const MAX_RESUMES = 6;

/** The tool Claude must call once at the end; strict mode guarantees the input matches the schema. */
function submitTool(withLinkedIn: boolean): Anthropic.Beta.Messages.BetaTool {
  return { name: SUBMIT_TOOL_NAME, description: SUBMIT_TOOL_DESCRIPTION, strict: true, input_schema: submitSchema(withLinkedIn) };
}

interface RunResult {
  input: Record<string, unknown>;
  usage: AiUsage;
}

/** One Claude request with server tools; resumes paused turns and returns the submit_company_data input. */
async function run(
  client: Anthropic,
  label: string,
  system: string,
  prompt: string,
  tools: Anthropic.Beta.Messages.BetaToolUnion[],
): Promise<RunResult> {
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const usage: AiUsage = { input: 0, output: 0, cachedInput: 0, searches: 0, fetches: 0 };
  const started = Date.now();
  let status: number | null = null;

  try {
    for (let i = 0; i <= MAX_RESUMES; i++) {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        // Extraction from pages, not deep reasoning: medium effort keeps cost and time down.
        output_config: { effort: "medium" },
        // If a safety classifier declines, the API retries on a fallback model inside the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system,
        tools,
        messages,
      });
      status = 200;
      // Anthropic's input_tokens excludes cache reads; count both so input is the total read.
      const cached = res.usage.cache_read_input_tokens ?? 0;
      usage.input += res.usage.input_tokens + cached;
      usage.cachedInput += cached;
      usage.output += res.usage.output_tokens;
      usage.searches += res.usage.server_tool_use?.web_search_requests ?? 0;
      usage.fetches += res.usage.server_tool_use?.web_fetch_requests ?? 0;

      if (res.stop_reason === "refusal") throw new Error("Claude declined the request");
      const submit = res.content.find(
        (b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use" && b.name === SUBMIT_TOOL_NAME,
      );
      if (submit) {
        record({ provider: label, method: "POST", url: "https://api.anthropic.com/v1/messages", status, ok: true, duration_ms: Date.now() - started });
        return { input: submit.input as Record<string, unknown>, usage };
      }
      // A long server-tool turn pauses; send it back unchanged and the server continues.
      if (res.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: res.content });
        continue;
      }
      if (res.stop_reason === "max_tokens") throw new Error("Claude ran out of output tokens");
      // Answered in text instead of calling the tool: ask once for the tool call.
      messages.push({ role: "assistant", content: res.content });
      messages.push({ role: "user", content: ASK_FOR_SUBMIT });
    }
    throw new Error(`Claude did not finish after ${MAX_RESUMES} continuations`);
  } catch (err) {
    const message =
      err instanceof Anthropic.AuthenticationError
        ? "Claude rejected the API key (ANTHROPIC_API_KEY)"
        : err instanceof Anthropic.RateLimitError
          ? "Claude rate limit reached, try again shortly"
          : err instanceof Anthropic.APIError
            ? `Claude API error ${err.status}: ${err.message}`
            : (err as Error).message;
    status = err instanceof Anthropic.APIError ? (err.status ?? null) : status;
    record({ provider: label, method: "POST", url: "https://api.anthropic.com/v1/messages", status, ok: false, duration_ms: Date.now() - started, error: message });
    throw new Error(message);
  }
}

export interface ClaudeEnrichment {
  website: SourceDataset;
  external: SourceDataset;
  linkedinUrl: string | null;
  warnings: string[];
}

/**
 * Claude method. Two independent reads, run in parallel:
 *  A) the company's own website only (web fetch limited to its domain), and
 *  B) the rest of the web (web search + fetch with the company's domain blocked),
 * so Source B can't just repeat the website.
 */
export async function enrichWithClaude(apiKey: string, opts: { url: string; domain: string }): Promise<ClaudeEnrichment> {
  // Web search + fetch turns can take a while; allow up to ~4 minutes per request.
  const client = new Anthropic({ apiKey, timeout: 240_000 });
  const warnings: string[] = [];

  const websiteTask = run(
    client,
    "Claude (website)",
    WEBSITE_SYSTEM,
    websitePrompt(opts.url),
    [
      { type: "web_fetch_20260318", name: "web_fetch", max_uses: 5, allowed_domains: [opts.domain] },
      submitTool(true),
    ],
  );

  const externalTask = run(
    client,
    "Claude (web search)",
    externalSystem(opts.domain),
    externalPrompt(opts.domain),
    [
      { type: "web_search_20260318", name: "web_search", max_uses: 5, blocked_domains: [opts.domain] },
      { type: "web_fetch_20260318", name: "web_fetch", max_uses: 4, blocked_domains: [opts.domain] },
      submitTool(false),
    ],
  );

  const [site, ext] = await Promise.allSettled([websiteTask, externalTask]);
  if (site.status === "rejected") throw new Error(`Claude could not read the website: ${site.reason?.message ?? site.reason}`);

  const website = toDataset(site.value.input, [opts.url]);
  const linkedinUrl = findLinkedInCompanyUrl([clean(site.value.input.linkedin_url)]);
  warnings.push(costNote("Claude website read", site.value.usage, PRICE));

  let external: SourceDataset = { fields: emptyFields(), source_urls: [] };
  if (ext.status === "fulfilled") {
    external = toDataset(ext.value.input, []);
    warnings.push(costNote("Claude web search", ext.value.usage, PRICE));
  } else {
    warnings.push(`Claude web search failed: ${ext.reason?.message ?? ext.reason}`);
  }
  warnings.push("Values found by Claude come with source pages — check the CEO, CTO and founder before saving.");
  return { website, external, linkedinUrl, warnings };
}
