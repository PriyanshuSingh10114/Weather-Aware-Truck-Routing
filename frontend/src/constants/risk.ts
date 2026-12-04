import type { ResolvedTheme } from '../utils/theme';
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
    bgClass: 'bg-emerald-50 dark:bg-emerald-950/60',
    textClass: 'text-emerald-800 dark:text-emerald-300',
    borderClass: 'border-emerald-200 dark:border-emerald-800/80',
    dotClass: 'bg-emerald-600 dark:bg-emerald-400',
  },
  moderate: {
    slug: 'moderate',
    label: 'Moderate',
    shortLabel: 'MOD',
    color: '#D97706',
    bgClass: 'bg-amber-50 dark:bg-amber-950/60',
    textClass: 'text-amber-800 dark:text-amber-300',
    borderClass: 'border-amber-200 dark:border-amber-800/80',
    dotClass: 'bg-amber-600 dark:bg-amber-400',
  },
  high: {
    slug: 'high',
    label: 'High',
    shortLabel: 'HIGH',
    color: '#EA580C',
    bgClass: 'bg-orange-50 dark:bg-orange-950/60',
    textClass: 'text-orange-800 dark:text-orange-300',
    borderClass: 'border-orange-200 dark:border-orange-800/80',
    dotClass: 'bg-orange-600 dark:bg-orange-400',
  },
  severe: {
    slug: 'severe',
    label: 'Severe',
    shortLabel: 'SEV',
    color: '#DC2626',
    bgClass: 'bg-red-50 dark:bg-red-950/60',
    textClass: 'text-red-800 dark:text-red-300',
    borderClass: 'border-red-200 dark:border-red-800/80',
    dotClass: 'bg-red-600 dark:bg-red-400',
  },
  no_travel: {
    slug: 'no_travel',
    label: 'No Travel',
    shortLabel: 'NO GO',
    color: '#7F1D1D',
    bgClass: 'bg-rose-950',
    textClass: 'text-white',
    borderClass: 'border-rose-900 dark:border-rose-700',
    dotClass: 'bg-rose-900',
  },
  unknown: {
    slug: 'unknown',
    label: 'Unknown',
    shortLabel: 'UNK',
    color: '#64748B',
    bgClass: 'bg-slate-100 dark:bg-slate-800',
    textClass: 'text-slate-700 dark:text-slate-300',
    borderClass: 'border-slate-300 dark:border-slate-600',
    dotClass: 'bg-slate-500 dark:bg-slate-400',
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

export const LIGHT_MAP_STYLE_URL =
  import.meta.env.VITE_MAP_LIGHT_STYLE_URL ||
  import.meta.env.VITE_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/positron';

export const DARK_MAP_STYLE_URL =
  import.meta.env.VITE_MAP_DARK_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/dark';

export const DEFAULT_MAP_STYLE_URL = LIGHT_MAP_STYLE_URL;

export function getMapStyleUrl(theme: ResolvedTheme): string {
  return theme === 'dark' ? DARK_MAP_STYLE_URL : LIGHT_MAP_STYLE_URL;
}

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
