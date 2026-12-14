"use client";

import { useState, type FormEvent } from "react";
import { ComparisonTable } from "@/components/ComparisonTable";
import { ScoreSummary } from "@/components/ScoreSummary";
import { SourcePanel } from "@/components/SourcePanel";
import type { ApiCall, EnrichmentResult } from "@/lib/types";

const STEPS = [
  "Scanning website with Firecrawl…",
  "Looking for the LinkedIn company URL…",
  "Fetching external data (Apollo or SerpAPI)…",
  "Comparing fields and calculating score…",
];

export default function Home() {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EnrichmentResult | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [calls, setCalls] = useState<ApiCall[]>([]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) {
      setError("Enter a company website URL.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    setCalls([]);
    setStep(0);
    // The API does all steps in one request; this just shows progress while it runs.
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 6000);
    try {
      const res = await fetch("/api/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      setCalls(Array.isArray(data.api_calls) ? data.api_calls : []);
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setResult(data as EnrichmentResult);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      clearInterval(timer);
      setLoading(false);
    }
  }

  const externalLabel = result?.external_source_type === "apollo" ? "Apollo" : "SerpAPI";

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">CRM · Test harness</p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">Company Intelligence &amp; Data Verification</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter a company website. Firecrawl scans it, then Apollo (if a LinkedIn page is found) or SerpAPI (if not)
          supplies a second dataset. The seven fields are compared and scored out of 10.
        </p>
      </header>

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
          {STEPS[step]} <span className="text-blue-600/70">(this can take 20–60 seconds)</span>
        </div>
      )}

      {error && (
        <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {calls.length > 0 && <ApiCallLog calls={calls} />}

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
            <SourcePanel title="Source A — Company website" subtitle="Extracted by Firecrawl" data={result.website} />
            <SourcePanel
              title={result.external_source_type === "apollo" ? "Source B — LinkedIn enrichment" : "Source B — Google Search"}
              subtitle={result.external_source_type === "apollo" ? "Retrieved from Apollo" : "Retrieved from SerpAPI"}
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

/** Shows the server-side provider calls, which the browser's Network tab can't see. */
function ApiCallLog({ calls }: { calls: ApiCall[] }) {
  return (
    <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
      <p className="font-medium text-slate-900">External API calls (made by the server)</p>
      <ul className="mt-2 space-y-1.5 font-mono text-xs">
        {calls.map((c, i) => (
          <li key={i} className="break-all">
            <span className={c.ok ? "text-green-700" : "text-red-700"}>{c.status ?? "ERR"}</span>{" "}
            <span className="font-semibold text-slate-800">{c.provider}</span>{" "}
            <span className="text-slate-500">{c.method}</span> {c.url}{" "}
            <span className="text-slate-400">({c.duration_ms} ms)</span>
            {c.error && <div className="mt-0.5 text-red-700">{c.error}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
