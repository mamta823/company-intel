import { FIELD_KEYS, FIELD_LABELS, type SourceDataset } from "@/lib/types";

export function SourcePanel({ title, badge, data }: { title: string; badge: string; data: SourceDataset }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-900">{title}</h3>
        <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-600">
          {badge}
        </span>
      </div>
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
