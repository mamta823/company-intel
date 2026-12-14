"use client";

import { useState, type FormEvent } from "react";
import { ComparisonTable } from "@/components/ComparisonTable";
import { CreditsPanel } from "@/components/CreditsPanel";
import { ScoreSummary } from "@/components/ScoreSummary";
import { SourcePanel } from "@/components/SourcePanel";
import type { CrawlMethod, EnrichmentResult } from "@/lib/types";

const STEPS: Record<CrawlMethod, string[]> = {
  manual: [
    "Scanning website with Firecrawl…",
    "Looking for the LinkedIn company URL…",
    "Fetching external data (Crustdata or SerpAPI)…",
    "Comparing fields and calculating score…",
  ],
  claude: [
    "Claude is reading the company website…",
    "Claude is searching other sites for the company…",
    "Claude is checking CEO, CTO and founders…",
    "Comparing fields and calculating score…",
  ],
  chatgpt: [
    "ChatGPT is reading the company website…",
    "ChatGPT is searching other sites for the company…",
    "ChatGPT is checking CEO, CTO and founders…",
    "Comparing fields and calculating score…",
  ],
};

const AI_NAME: Partial<Record<CrawlMethod, string>> = { claude: "Claude", chatgpt: "ChatGPT" };

const WAIT: Record<CrawlMethod, string> = { manual: "20–60 seconds", claude: "1–3 minutes", chatgpt: "1–3 minutes" };

export default function Home() {
  const [url, setUrl] = useState("");
  const [method, setMethod] = useState<CrawlMethod>("manual");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EnrichmentResult | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  // Bumped after each enrichment so the credits panel shows the new balances.
  const [creditsKey, setCreditsKey] = useState(0);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) {
      setError("Enter a company website URL.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    setStep(0);
    // The API does all steps in one request; this just shows progress while it runs.
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS[method].length - 1)), method === "manual" ? 6000 : 20000);
    try {
      const res = await fetch("/api/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, method }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setResult(data as EnrichmentResult);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      clearInterval(timer);
      setLoading(false);
      setCreditsKey((k) => k + 1);
    }
  }

  const external = result?.external_source_type;
  const ai = result ? AI_NAME[result.method] : undefined;
  const externalLabel = ai ?? (external === "crustdata" ? "Crustdata" : "SerpAPI");

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">CRM · Test harness</p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">Company Intelligence &amp; Data Verification</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter a company website and pick a crawling method. <strong className="font-medium">Manual</strong>: Firecrawl scans the site, then
          Crustdata (if a LinkedIn page is found) or SerpAPI supplies a second dataset. <strong className="font-medium">Claude</strong>: Claude reads the
          site and searches other sites itself; <strong className="font-medium">ChatGPT</strong> does the same with OpenAI. The fields are compared and scored out of 10.
        </p>
      </header>

      <CreditsPanel refreshKey={creditsKey} />

      <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row">
        <label htmlFor="url" className="sr-only">Company website URL</label>
        <input
          id="url"
          type="text"
          inputMode="url"
          placeholder="https://example.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={loading}
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-50"
        />
        <label htmlFor="method" className="sr-only">Crawling method</label>
        <select
          id="method"
          value={method}
          onChange={(e) => setMethod(e.target.value as CrawlMethod)}
          disabled={loading}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-50"
        >
          <option value="manual">Manual (Firecrawl + Crustdata / SerpAPI)</option>
          <option value="claude">Claude (AI web crawl)</option>
          <option value="chatgpt">ChatGPT (AI web crawl)</option>
        </select>
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Enriching…" : "Enrich"}
        </button>
      </form>

      {loading && (
        <div className="mt-6 flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-300 border-t-blue-700" />
          {STEPS[method][step]} <span className="text-blue-600/70">(this can take {WAIT[method]})</span>
        </div>
      )}

      {error && (
        <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-8 space-y-6">
          {result.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="font-medium">Notes</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <ScoreSummary result={result} />

          <div className="grid gap-6 md:grid-cols-2">
            <SourcePanel
              title="Company website"
              badge={ai ? `Extracted by ${ai}` : "Extracted by Firecrawl"}
              data={result.website}
            />
            <SourcePanel
              title={ai ? "Web search" : external === "crustdata" ? "LinkedIn enrichment" : "Google search"}
              badge={ai ? `Retrieved by ${ai}` : external === "crustdata" ? "Retrieved from Crustdata" : "Retrieved from SerpAPI"}
              data={result.external}
            />
          </div>

          <ComparisonTable fields={result.fields} externalLabel={externalLabel} />

          <div>
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="text-sm font-medium text-blue-600 hover:underline"
            >
              {showRaw ? "Hide" : "Show"} raw API response
            </button>
            {showRaw && (
              <pre className="mt-2 max-h-[32rem] overflow-auto rounded-xl bg-slate-900 p-4 text-xs text-slate-100">
                {JSON.stringify(result, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

