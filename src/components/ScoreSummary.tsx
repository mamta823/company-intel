import type { EnrichmentResult } from "@/lib/types";

function scoreColor(score: number | null) {
  if (score === null) return "text-slate-500";
  if (score >= 8) return "text-emerald-600";
  if (score >= 5) return "text-amber-600";
  return "text-red-600";
}

export function ScoreSummary({ result }: { result: EnrichmentResult }) {
  const c = result.comparison;
  const sourceLabel =
    result.external_source_type === "claude"
      ? "Claude (web search, company site excluded)"
      : result.external_source_type === "chatgpt"
        ? "ChatGPT (web search, company site excluded)"
      : result.external_source_type === "crustdata"
        ? "Crustdata (LinkedIn found)"
        : "SerpAPI (Google Search fallback)";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Company enrichment result</p>
          <h2 className="mt-1 truncate text-xl font-semibold text-slate-900">
            {result.website.fields.company_name ?? new URL(result.input_url).hostname}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {result.input_url} · Completed {new Date(result.checked_at).toLocaleString()}
          </p>
          <p className="mt-3 text-sm text-slate-700">
            External source: <span className="font-medium">{sourceLabel}</span>
            {result.linkedin_url && (
              <>
                {" · "}
                <a href={result.linkedin_url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                  LinkedIn page
                </a>
              </>
            )}
          </p>
        </div>

        <div className="text-right">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Match score</p>
          <p className={`text-4xl font-bold tabular-nums ${scoreColor(c.score)}`}>
            {c.score === null ? "N/A" : c.score.toFixed(2)}
            <span className="text-lg font-medium text-slate-400"> / 10</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {c.matching_fields} of {c.comparable_fields} comparable fields match
          </p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Match", c.matching_fields, "text-emerald-700"],
          ["Mismatch", c.mismatching_fields, "text-red-700"],
          ["Review", c.review_fields, "text-amber-700"],
          ["Not available", c.unavailable_fields, "text-slate-600"],
        ].map(([label, n, cls]) => (
          <div key={label as string} className="rounded-lg bg-slate-50 px-4 py-3">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className={`text-2xl font-semibold tabular-nums ${cls}`}>{n}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-4 text-xs text-slate-500">
        Score = matching comparable fields ÷ total comparable fields × 10. Review counts as not matching; Not available
        is left out. The score measures agreement between two sources, not verified accuracy.
      </p>
    </section>
  );
}
