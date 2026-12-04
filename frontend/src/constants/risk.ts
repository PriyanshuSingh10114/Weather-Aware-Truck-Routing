import type { RiskSlug } from '../types/routing';

export interface RiskMeta {
  slug: RiskSlug;
  label: string;
  shortLabel: string;
  color: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  dotClass: string;
}

export const RISK_META: Record<RiskSlug, RiskMeta> = {
  low: {
    slug: 'low',
    label: 'Low',
    shortLabel: 'LOW',
    color: '#16A34A',
    bgClass: 'bg-emerald-50',
    textClass: 'text-emerald-800',
    borderClass: 'border-emerald-200',
    dotClass: 'bg-emerald-600',
  },
  moderate: {
    slug: 'moderate',
    label: 'Moderate',
    shortLabel: 'MOD',
    color: '#D97706',
    bgClass: 'bg-amber-50',
    textClass: 'text-amber-800',
    borderClass: 'border-amber-200',
    dotClass: 'bg-amber-600',
  },
  high: {
    slug: 'high',
    label: 'High',
    shortLabel: 'HIGH',
    color: '#EA580C',
    bgClass: 'bg-orange-50',
    textClass: 'text-orange-800',
    borderClass: 'border-orange-200',
    dotClass: 'bg-orange-600',
  },
  severe: {
    slug: 'severe',
    label: 'Severe',
    shortLabel: 'SEV',
    color: '#DC2626',
    bgClass: 'bg-red-50',
    textClass: 'text-red-800',
    borderClass: 'border-red-200',
    dotClass: 'bg-red-600',
  },
  no_travel: {
    slug: 'no_travel',
    label: 'No Travel',
    shortLabel: 'NO GO',
    color: '#7F1D1D',
    bgClass: 'bg-rose-950',
    textClass: 'text-white',
    borderClass: 'border-rose-900',
    dotClass: 'bg-rose-900',
  },
  unknown: {
    slug: 'unknown',
    label: 'Unknown',
    shortLabel: 'UNK',
    color: '#64748B',
    bgClass: 'bg-slate-100',
    textClass: 'text-slate-700',
    borderClass: 'border-slate-300',
    dotClass: 'bg-slate-500',
  },
};

export const RISK_ORDER: RiskSlug[] = [
  'low',
  'moderate',
  'high',
  'severe',
  'no_travel',
  'unknown',
];

export const DEFAULT_MAP_STYLE_URL =
  import.meta.env.VITE_MAP_STYLE_URL ||
  'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';

export const EXAMPLE_TRIP = {
  origin: {
    id: 'example-chicago',
    label: 'Chicago, IL, USA',
    latitude: 41.8781,
    longitude: -87.6298,
    timezone: 'America/Chicago',
    utc_offset: '-06:00',
    country_code: 'USA',
    state_code: 'IL',
    city: 'Chicago',
  },
  destination: {
    id: 'example-detroit',
    label: 'Detroit, MI, USA',
    latitude: 42.3314,
    longitude: -83.0458,
    timezone: 'America/Detroit',
    utc_offset: '-05:00',
    country_code: 'USA',
    state_code: 'MI',
    city: 'Detroit',
  },
  loadWeightLb: 42000,
  checkpointIntervalMiles: 25 as const,
};
