import { RISK_META, RISK_ORDER } from '../../constants/risk';

interface RiskLegendProps {
  showUnknownNotice?: boolean;
}

export function RiskLegend({ showUnknownNotice = true }: RiskLegendProps) {
  return (
    <div className="rounded-xl border border-hc-border bg-hc-surface/95 px-3.5 py-2.5 text-[11px] shadow-float backdrop-blur-sm">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <p className="font-semibold tracking-tight text-hc-text">Weather risk scale</p>
        <span className="hidden text-[10px] font-medium text-hc-muted sm:inline">
          ETA-matched
        </span>
      </div>
      <div className="grid grid-cols-3 gap-x-3 gap-y-1 sm:grid-cols-6">
        {RISK_ORDER.map((slug) => {
          const meta = RISK_META[slug];
          const isUnknown = slug === 'unknown';
          const isNoTravel = slug === 'no_travel';
          return (
            <div key={slug} className="flex items-center gap-1.5">
              <span
                className={`inline-block h-2.5 w-2.5 shrink-0 ${
                  isUnknown
                    ? 'rounded-full border border-dashed border-slate-500 dark:border-slate-400'
                    : isNoTravel
                      ? 'rounded-[3px] ring-1 ring-rose-950/40 dark:ring-rose-400/50'
                      : 'rounded-full'
                }`}
                style={{
                  backgroundColor: isUnknown ? 'rgba(100, 116, 139, 0.25)' : meta.color,
                }}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap font-medium text-hc-text">{meta.label}</span>
            </div>
          );
        })}
      </div>
      {showUnknownNotice && (
        <p className="mt-1.5 border-t border-hc-border pt-1 text-[10px] leading-snug text-hc-muted">
          Dashed slate indicates missing forecast coverage (never classified as Low).
        </p>
      )}
    </div>
  );
}
