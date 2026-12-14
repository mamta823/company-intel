"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProviderCredits } from "@/lib/credits";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

function tone(share: number | null) {
  if (share === null) return { bar: "bg-slate-300", text: "text-slate-900" };
  if (share < 0.05) return { bar: "bg-red-500", text: "text-red-600" };
  if (share < 0.2) return { bar: "bg-amber-500", text: "text-amber-600" };
  return { bar: "bg-emerald-500", text: "text-slate-900" };
}

function CreditCard({ c }: { c: ProviderCredits }) {
  const share = c.remaining !== null && c.limit ? Math.max(0, Math.min(1, c.remaining / c.limit)) : null;
  const t = tone(share);
  return (
    <div className="rounded-lg bg-slate-50 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-700">{c.label}</p>
        {c.plan && <span className="truncate text-xs text-slate-500">{c.plan}</span>}
      </div>
      {c.error ? (
        <p className="mt-2 text-xs text-red-600">{c.error}</p>
      ) : c.note ? (
        <p className="mt-2 text-xs text-slate-600">
          {c.note}{" "}
          {c.link && (
            <a href={c.link} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
              Check balance
            </a>
          )}
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate-500">
            <span className={`text-xl font-semibold ${t.text}`}>{c.remaining !== null ? fmt(c.remaining) : "—"}</span>
            {c.limit ? ` / ${fmt(c.limit)}` : ""} {c.unit} left
          </p>
          {share !== null && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200" role="presentation">
              <div className={`h-full rounded-full ${t.bar}`} style={{ width: `${share * 100}%` }} />
            </div>
          )}
          <p className="mt-2 text-xs text-slate-500">
            {c.expires_at
              ? `Expires ${day(c.expires_at)}`
              : c.resets_at
                ? `Resets ${day(c.resets_at)}`
                : "No reset date reported"}
          </p>
        </>
      )}
    </div>
  );
}

/** Live API balances. Reloads when `refreshKey` changes (after each enrichment) or on Refresh. */
export function CreditsPanel({ refreshKey }: { refreshKey: number }) {
  const [credits, setCredits] = useState<ProviderCredits[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/credits", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setCredits(data.providers);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching on mount and after each enrichment is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, refreshKey]);

  return (
    <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-900">API credits</h2>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="text-sm font-medium text-blue-600 hover:underline disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? "Checking…" : "Refresh"}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {(credits ?? []).map((c) => (
          <CreditCard key={c.provider} c={c} />
        ))}
        {!credits && !error && <p className="text-sm text-slate-500">Checking balances…</p>}
      </div>
    </section>
  );
}
