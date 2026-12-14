import type { FieldComparison } from "@/lib/types";
import { StatusBadge } from "./StatusBadge";

export function ComparisonTable({ fields, externalLabel }: { fields: FieldComparison[]; externalLabel: string }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 px-5 py-3">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-900">Field comparison</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-2.5 font-medium">Field</th>
              <th className="px-5 py-2.5 font-medium">Website (Firecrawl)</th>
              <th className="px-5 py-2.5 font-medium">External ({externalLabel})</th>
              <th className="px-5 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {fields.map((f) => (
              <tr key={f.key} className="align-top">
                <td className="whitespace-nowrap px-5 py-3 font-medium text-slate-700">{f.label}</td>
                <td className="px-5 py-3 text-slate-900">{f.website ?? <span className="italic text-slate-400">—</span>}</td>
                <td className="px-5 py-3 text-slate-900">{f.external ?? <span className="italic text-slate-400">—</span>}</td>
                <td className="whitespace-nowrap px-5 py-3">
                  <StatusBadge status={f.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
