import "server-only";
import OpenAI from "openai";
import type { FunctionTool, ResponseFunctionToolCall, Tool, WebSearchTool } from "openai/resources/responses/responses";
import { clean, record } from "@/lib/http";
import {
  ASK_FOR_SUBMIT, costNote, externalPrompt, externalSystem, submitSchema, SUBMIT_TOOL_DESCRIPTION, SUBMIT_TOOL_NAME,
  toDataset, websitePrompt, WEBSITE_SYSTEM, type AiPrice, type AiUsage,
} from "@/lib/providers/ai-shared";
import { findLinkedInCompanyUrl } from "@/lib/providers/firecrawl";
import { emptyFields, type SourceDataset } from "@/lib/types";

// ChatGPT crawling method: an OpenAI model searches and opens pages with the Responses API web_search tool,
// in place of Firecrawl, Crustdata and SerpAPI.
// OpenAI's recommended model for web search; override with OPENAI_MODEL (e.g. gpt-6.2-sol, which costs less).
const DEFAULT_MODEL = "gpt-6.3-astra";
// List prices (USD) for the cost note: per token, and $10 per 1,000 web search calls.
// https://developers.openai.com/api/docs/pricing
const PRICES: Record<string, AiPrice> = {
  "gpt-6.3-astra": { input: 8 / 1e6, output: 40 / 1e6, cachedInput: 0.4 / 1e6, search: 10 / 1000 },
  "gpt-6.2-sol": { input: 2 / 1e6, output: 10 / 1e6, cachedInput: 0.1 / 1e6, search: 10 / 1000 },
};
const MAX_FOLLOW_UPS = 2;

function submitTool(withLinkedIn: boolean): FunctionTool {
  return {
    type: "function",
    name: SUBMIT_TOOL_NAME,
    description: SUBMIT_TOOL_DESCRIPTION,
    strict: true,
    parameters: submitSchema(withLinkedIn),
  };
}

/** web_search limited to the company's own site. */
const searchOnly = (domain: string): WebSearchTool => ({ type: "web_search", filters: { allowed_domains: [domain] } });

/** web_search that excludes the company's own site. `blocked_domains` is a documented API filter the SDK types omit. */
const searchExcept = (domain: string): Tool =>
  ({ type: "web_search", filters: { blocked_domains: [domain] } }) as unknown as WebSearchTool;

interface RunResult {
  input: Record<string, unknown>;
  usage: AiUsage;
}

async function run(client: OpenAI, model: string, label: string, system: string, prompt: string, tools: Tool[]): Promise<RunResult> {
  const usage: AiUsage = { input: 0, output: 0, cachedInput: 0, searches: 0, fetches: 0 };
  const started = Date.now();
  let previous: string | undefined;
  let input: string = prompt;

  try {
    for (let i = 0; i <= MAX_FOLLOW_UPS; i++) {
      const res = await client.responses.create({
        model,
        instructions: system,
        input,
        tools,
        tool_choice: "auto",
        // Searching and extracting, not deep reasoning: low effort keeps cost and time down.
        reasoning: { effort: "low" },
        max_tool_calls: 8,
        ...(previous ? { previous_response_id: previous } : {}),
      });
      usage.input += res.usage?.input_tokens ?? 0;
      usage.cachedInput += res.usage?.input_tokens_details?.cached_tokens ?? 0;
      usage.output += res.usage?.output_tokens ?? 0;
      for (const item of res.output) {
        if (item.type !== "web_search_call") continue;
        if (item.action?.type === "open_page") usage.fetches += 1;
        else usage.searches += 1;
      }

      const refusal = res.output.some((o) => o.type === "message" && o.content.some((c) => c.type === "refusal"));
      if (refusal) throw new Error("ChatGPT declined the request");
      const call = res.output.find(
        (o): o is ResponseFunctionToolCall => o.type === "function_call" && o.name === SUBMIT_TOOL_NAME,
      );
      if (call) {
        record({ provider: label, method: "POST", url: "https://api.openai.com/v1/responses", status: 200, ok: true, duration_ms: Date.now() - started });
        return { input: JSON.parse(call.arguments) as Record<string, unknown>, usage };
      }
      if (res.status === "incomplete") throw new Error(`ChatGPT stopped early (${res.incomplete_details?.reason ?? "incomplete"})`);
      // Answered in text instead of calling the function: ask once more, continuing the same conversation.
      previous = res.id;
      input = ASK_FOR_SUBMIT;
    }
    throw new Error("ChatGPT did not return the company data");
  } catch (err) {
    const message =
      err instanceof OpenAI.AuthenticationError
        ? "OpenAI rejected the API key (OPENAI_API_KEY)"
        : err instanceof OpenAI.RateLimitError
          ? "OpenAI rate limit or quota reached (check your OpenAI billing)"
          : err instanceof OpenAI.APIError
            ? `OpenAI API error ${err.status}: ${err.message}`
            : (err as Error).message;
    const status = err instanceof OpenAI.APIError ? (err.status ?? null) : null;
    record({ provider: label, method: "POST", url: "https://api.openai.com/v1/responses", status, ok: false, duration_ms: Date.now() - started, error: message });
    throw new Error(message);
  }
}

export interface ChatGptEnrichment {
  website: SourceDataset;
  external: SourceDataset;
  linkedinUrl: string | null;
  warnings: string[];
}

/**
 * ChatGPT method. Two independent reads, run in parallel:
 *  A) web search limited to the company's own domain, and
 *  B) web search with the company's domain blocked,
 * so Source B can't just repeat the website.
 */
export async function enrichWithChatGpt(
  apiKey: string,
  opts: { url: string; domain: string; model?: string },
): Promise<ChatGptEnrichment> {
  const model = opts.model || DEFAULT_MODEL;
  const client = new OpenAI({ apiKey, timeout: 240_000 });
  const warnings: string[] = [];

  const [site, ext] = await Promise.allSettled([
    run(client, model, "ChatGPT (website)", WEBSITE_SYSTEM, websitePrompt(opts.url), [searchOnly(opts.domain), submitTool(true)]),
    run(client, model, "ChatGPT (web search)", externalSystem(opts.domain), externalPrompt(opts.domain), [searchExcept(opts.domain), submitTool(false)]),
  ]);
  if (site.status === "rejected") throw new Error(`ChatGPT could not read the website: ${site.reason?.message ?? site.reason}`);

  const price = PRICES[model];
  const note = (label: string, u: AiUsage) =>
    price ? costNote(label, u, price) : `${label}: ${u.input.toLocaleString("en-US")} input + ${u.output.toLocaleString("en-US")} output tokens, ${u.searches} searches.`;

  const website = toDataset(site.value.input, [opts.url]);
  const linkedinUrl = findLinkedInCompanyUrl([clean(site.value.input.linkedin_url)]);
  warnings.push(note(`ChatGPT (${model}) website read`, site.value.usage));

  let external: SourceDataset = { fields: emptyFields(), source_urls: [] };
  if (ext.status === "fulfilled") {
    external = toDataset(ext.value.input, []);
    warnings.push(note(`ChatGPT (${model}) web search`, ext.value.usage));
  } else {
    warnings.push(`ChatGPT web search failed: ${ext.reason?.message ?? ext.reason}`);
  }
  warnings.push("Values found by ChatGPT come with source pages — check the CEO, CTO and founder before saving.");
  return { website, external, linkedinUrl, warnings };
}
