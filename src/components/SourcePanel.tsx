import { FIELD_KEYS, FIELD_LABELS, type SourceDataset } from "@/lib/types";

export function SourcePanel({ title, subtitle, data }: { title: string; subtitle: string; data: SourceDataset }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-900">{title}</h3>
      <p className="text-xs text-slate-500">{subtitle}</p>
      <dl className="mt-4 space-y-2.5">
        {FIELD_KEYS.map((k) => (
          <div key={k} className="grid grid-cols-[8.5rem_1fr] gap-2 text-sm">
            <dt className="text-slate-500">{FIELD_LABELS[k]}</dt>
            <dd className={data.fields[k] ? "break-words text-slate-900" : "italic text-slate-400"}>
              {data.fields[k] ?? "Not found"}
            </dd>
          </div>
        ))}
      </dl>
      {data.source_urls.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <p className="text-xs font-medium text-slate-500">Sources</p>
          <ul className="mt-1 space-y-0.5">
            {data.source_urls.map((u) => (
              <li key={u} className="truncate text-xs">
                <a href={u} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                  {u}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
