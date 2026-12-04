import type { ReactNode } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { RISK_META } from '../../constants/risk';
import type { RiskSlug } from '../../types/routing';

interface BadgeProps {
  children: ReactNode;
  className?: string;
}

export function Badge({ children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium leading-tight ${className}`}
    >
      {children}
    </span>
  );
}

interface RiskBadgeProps {
  risk: RiskSlug;
  compact?: boolean;
  loadEscalated?: boolean;
}

export function RiskBadge({ risk, compact = false, loadEscalated = false }: RiskBadgeProps) {
  const meta = RISK_META[risk] || RISK_META.unknown;

  const Icon =
    risk === 'low'
      ? CheckCircle2
      : risk === 'moderate'
        ? AlertTriangle
        : risk === 'high'
          ? ShieldAlert
          : risk === 'severe'
            ? AlertOctagon
            : risk === 'no_travel'
              ? AlertOctagon
              : HelpCircle;

  return (
    <Badge
      className={`${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{compact ? meta.shortLabel : meta.label}</span>
      {loadEscalated && (
        <span className="ml-0.5 rounded bg-black/10 px-1 text-[10px] font-semibold uppercase">
          Load+
        </span>
      )}
    </Badge>
  );
}

export function RecommendedBadge() {
  return (
    <Badge className="border-emerald-300 bg-emerald-50 text-emerald-800">
      <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Recommended</span>
    </Badge>
  );
}
