import { RISK_META, RISK_ORDER } from '../../constants/risk';

interface RiskLegendProps {
  showUnknownNotice?: boolean;
}

export function RiskLegend({ showUnknownNotice = true }: RiskLegendProps) {
  return (
    <div className="rounded-lg border border-slate-200/90 bg-white/95 px-3 py-2 text-[11px] shadow-md backdrop-blur-sm">
      <p className="mb-1.5 font-semibold text-slate-800">Weather Risk Legend</p>
      <div className="grid grid-cols-3 gap-x-2.5 gap-y-1 xl:grid-cols-6">
        {RISK_ORDER.map((slug) => {
          const meta = RISK_META[slug];
          return (
            <div key={slug} className="flex items-center gap-1.5">
              <span
                className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                  slug === 'unknown' ? 'border border-dashed border-slate-600' : ''
                }`}
                style={{ backgroundColor: meta.color }}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap font-medium text-slate-700">{meta.label}</span>
            </div>
          );
        })}
      </div>
      {showUnknownNotice && (
        <p className="mt-1 text-[10px] text-slate-500">
          Dashed slate markers indicate missing forecast coverage (never classified as Low).
        </p>
      )}
    </div>
  );
}
