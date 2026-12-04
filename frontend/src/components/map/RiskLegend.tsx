import { RISK_META, RISK_ORDER } from '../../constants/risk';

interface RiskLegendProps {
  showUnknownNotice?: boolean;
}

export function RiskLegend({ showUnknownNotice = true }: RiskLegendProps) {
  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-white/95 px-3 py-2 text-[11px] shadow-float backdrop-blur-sm">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="font-semibold tracking-tight text-[#101C2C]">Weather Risk Scale</p>
        <span className="hidden text-[10px] font-medium text-[#64748B] sm:inline">
          ETA-matched
        </span>
      </div>
      <div className="grid grid-cols-3 gap-x-2.5 gap-y-1 sm:grid-cols-6">
        {RISK_ORDER.map((slug) => {
          const meta = RISK_META[slug];
          const isUnknown = slug === 'unknown';
          const isNoTravel = slug === 'no_travel';
          return (
            <div key={slug} className="flex items-center gap-1.5">
              <span
                className={`inline-block h-2.5 w-2.5 shrink-0 ${
                  isUnknown
                    ? 'rounded-full border border-dashed border-[#475569]'
                    : isNoTravel
                      ? 'rounded-[2px] ring-1 ring-rose-950/30'
                      : 'rounded-full'
                }`}
                style={{
                  backgroundColor: isUnknown ? 'rgba(100, 116, 139, 0.25)' : meta.color,
                }}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap font-medium text-[#334155]">{meta.label}</span>
            </div>
          );
        })}
      </div>
      {showUnknownNotice && (
        <p className="mt-1.5 border-t border-slate-100 pt-1 text-[10px] leading-snug text-[#64748B]">
          Dashed slate markers denote missing forecast coverage (never classified as Low).
        </p>
      )}
    </div>
  );
}
