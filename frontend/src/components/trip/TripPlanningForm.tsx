import { ArrowRight, ArrowUpDown, Clock, Edit3, Loader2 } from 'lucide-react';
import { useMemo } from 'react';
import { type Resolver, useForm } from 'react-hook-form';
import { z } from 'zod';
import { EXAMPLE_TRIP } from '../../constants/risk';
import type { GeocodingResult, RouteAnalyzeRequest } from '../../types/routing';
import {
  buildIsoWithTimezone,
  formatUtcOffsetLabel,
  getBrowserTimezone,
  getDefaultDepartureDateTime,
} from '../../utils/datetime';
import { AddressAutocomplete } from './AddressAutocomplete';

const locationSchema = z.object({
  id: z.string(),
  label: z.string().min(1),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  timezone: z.string().nullable(),
  utc_offset: z.string().nullable(),
  country_code: z.string().nullable(),
  state_code: z.string().nullable(),
  city: z.string().nullable(),
});

function haversineMetersSimple(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const tripFormSchema = z
  .object({
    origin: locationSchema.nullable(),
    destination: locationSchema.nullable(),
    departureDate: z.string().min(1, 'Select a departure date.'),
    departureTime: z.string().min(1, 'Select a departure time.'),
    loadWeightLb: z
      .number({ message: 'Enter cargo weight in pounds.' })
      .finite('Load weight must be a finite number.')
      .positive('Load weight must be greater than 0 lb.')
      .max(120000, 'Load weight cannot exceed 120,000 lb.'),
    checkpointIntervalMiles: z.union([z.literal(10), z.literal(25), z.literal(50)]),
  })
  .superRefine((val, ctx) => {
    if (!val.origin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['origin'],
        message: 'Select a verified origin location from suggestions.',
      });
    }
    if (!val.destination) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['destination'],
        message: 'Select a verified destination location from suggestions.',
      });
    }
    if (val.origin && val.destination) {
      const dist = haversineMetersSimple(
        val.origin.latitude,
        val.origin.longitude,
        val.destination.latitude,
        val.destination.longitude
      );
      if (dist < 100) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['destination'],
          message: 'Origin and destination must be distinct locations.',
        });
      }
    }

    const tz = val.origin?.timezone || getBrowserTimezone();
    try {
      const iso = buildIsoWithTimezone(val.departureDate, val.departureTime, tz);
      const depMs = new Date(iso).getTime();
      const nowMs = Date.now();
      if (Number.isNaN(depMs)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['departureDate'],
          message: 'Invalid departure date or time.',
        });
      } else if (depMs < nowMs - 2 * 3600_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['departureDate'],
          message: 'Departure cannot be more than 2 hours in the past.',
        });
      } else if (depMs > nowMs + 144 * 3600_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['departureDate'],
          message: 'Departure exceeds the 6-day hourly forecast window.',
        });
      }
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['departureDate'],
        message: 'Enter a valid departure date and time.',
      });
    }
  });

type TripFormValues = z.infer<typeof tripFormSchema>;

const tripFormResolver: Resolver<TripFormValues> = async (values) => {
  const parsed = tripFormSchema.safeParse(values);
  if (parsed.success) {
    return { values: parsed.data, errors: {} };
  }
  const errors: Record<string, { type: string; message: string }> = {};
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !errors[key]) {
      errors[key] = { type: String(issue.code), message: issue.message };
    }
  }
  return { values: {}, errors };
};

interface TripPlanningFormProps {
  onSubmitTrip: (request: RouteAnalyzeRequest, originTimezone: string) => void;
  isSubmitting: boolean;
  isCollapsed?: boolean;
  onExpand?: () => void;
}

export function TripPlanningForm({
  onSubmitTrip,
  isSubmitting,
  isCollapsed = false,
  onExpand,
}: TripPlanningFormProps) {
  const browserTz = useMemo(() => getBrowserTimezone(), []);
  const defaultDt = useMemo(() => getDefaultDepartureDateTime(browserTz), [browserTz]);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isValid },
  } = useForm<TripFormValues>({
    resolver: tripFormResolver,
    mode: 'onChange',
    defaultValues: {
      origin: null,
      destination: null,
      departureDate: defaultDt.date,
      departureTime: defaultDt.time,
      loadWeightLb: 42000,
      checkpointIntervalMiles: 25,
    },
  });

  const origin = watch('origin');
  const destination = watch('destination');
  const loadWeight = watch('loadWeightLb');
  const checkpointInterval = watch('checkpointIntervalMiles');
  const knownOriginTimezone = origin?.timezone || null;

  const tzOffsetLabel = useMemo(() => {
    if (!knownOriginTimezone) return '';
    return origin?.utc_offset
      ? `UTC${origin.utc_offset}`
      : formatUtcOffsetLabel(knownOriginTimezone);
  }, [origin?.utc_offset, knownOriginTimezone]);

  const handleLoadExample = () => {
    const exampleTz = EXAMPLE_TRIP.origin.timezone || browserTz;
    const nextDt = getDefaultDepartureDateTime(exampleTz);
    setValue('origin', EXAMPLE_TRIP.origin, { shouldValidate: true });
    setValue('destination', EXAMPLE_TRIP.destination, { shouldValidate: true });
    setValue('departureDate', nextDt.date, { shouldValidate: true });
    setValue('departureTime', nextDt.time, { shouldValidate: true });
    setValue('loadWeightLb', EXAMPLE_TRIP.loadWeightLb, { shouldValidate: true });
    setValue('checkpointIntervalMiles', EXAMPLE_TRIP.checkpointIntervalMiles, {
      shouldValidate: true,
    });
  };

  const handleSwapLocations = () => {
    if (!origin && !destination) return;
    const prevOrigin = origin;
    const prevDest = destination;
    setValue('origin', prevDest, { shouldValidate: true });
    setValue('destination', prevOrigin, { shouldValidate: true });
  };

  const onValidSubmit = (values: TripFormValues) => {
    if (!values.origin || !values.destination) return;
    const tz = values.origin.timezone || browserTz;
    const departureIso = buildIsoWithTimezone(values.departureDate, values.departureTime, tz);

    onSubmitTrip(
      {
        origin: {
          label: values.origin.label,
          latitude: values.origin.latitude,
          longitude: values.origin.longitude,
          timezone: tz,
        },
        destination: {
          label: values.destination.label,
          latitude: values.destination.latitude,
          longitude: values.destination.longitude,
          timezone: values.destination.timezone,
        },
        departure_at: departureIso,
        load_weight_lb: values.loadWeightLb,
        checkpoint_interval_miles: values.checkpointIntervalMiles,
      },
      tz
    );
  };

  if (isCollapsed && origin && destination && onExpand) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-950">
              <span className="truncate">{origin.city || origin.label}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" aria-hidden="true" />
              <span className="truncate">{destination.city || destination.label}</span>
            </div>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {Number(loadWeight || 0).toLocaleString('en-US')} lb cargo · {checkpointInterval} mi
              spacing{knownOriginTimezone ? ` · ${knownOriginTimezone}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onExpand}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-panel transition hover:border-slate-300 hover:text-slate-950 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
          >
            <Edit3 className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
            <span>Edit trip</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onValidSubmit)} className="space-y-4" noValidate>
      <div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-bold tracking-[-0.02em] text-slate-950 leading-tight">
              Plan your next trip
            </h1>
            <p className="mt-1 text-[13px] leading-snug text-slate-500">
              Weather intelligence for every mile across commercial freight corridors.
            </p>
          </div>
        </div>
      </div>

      {/* Connected Origin / Destination Inputs with Swap */}
      <div className="relative space-y-3">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-[18px] top-[40px] bottom-[22px] z-10 w-px border-l border-dashed border-slate-300"
        />

        <AddressAutocomplete
          id="origin-input"
          label="Origin"
          variant="origin"
          placeholder="City, address, or freight hub"
          selected={origin as GeocodingResult | null}
          onSelect={(loc) => setValue('origin', loc, { shouldValidate: true })}
          error={errors.origin?.message}
        />

        <div className="relative flex items-center justify-end">
          <button
            type="button"
            onClick={handleSwapLocations}
            disabled={!origin && !destination}
            aria-label="Swap origin and destination"
            title="Swap origin and destination"
            className="z-20 -my-2 inline-flex h-7 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-600 shadow-panel transition hover:border-[#0D9488] hover:text-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
            <span>Swap</span>
          </button>
        </div>

        <AddressAutocomplete
          id="destination-input"
          label="Destination"
          variant="destination"
          placeholder="City, address, or terminal"
          selected={destination as GeocodingResult | null}
          onSelect={(loc) => setValue('destination', loc, { shouldValidate: true })}
          error={errors.destination?.message}
        />
      </div>

      {/* Known Origin Timezone (only shown after origin timezone is resolved) */}
      {knownOriginTimezone && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <Clock className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
            <span>Origin timezone</span>
          </span>
          <span className="font-medium text-slate-900 tabular-nums">
            {knownOriginTimezone}{' '}
            <span className="text-slate-500">({tzOffsetLabel})</span>
          </span>
        </div>
      )}

      {/* Departure Schedule */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="departure-date"
            className="mb-1.5 block text-[13px] font-medium text-slate-700"
          >
            Departure date
          </label>
          <input
            id="departure-date"
            type="date"
            {...register('departureDate')}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-900 tabular-nums transition hover:border-slate-300 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/15"
          />
          {errors.departureDate && (
            <p className="mt-1.5 text-xs font-medium text-red-600">
              {errors.departureDate.message}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="departure-time"
            className="mb-1.5 block text-[13px] font-medium text-slate-700"
          >
            Departure time
          </label>
          <input
            id="departure-time"
            type="time"
            {...register('departureTime')}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-900 tabular-nums transition hover:border-slate-300 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/15"
          />
          {errors.departureTime && (
            <p className="mt-1.5 text-xs font-medium text-red-600">
              {errors.departureTime.message}
            </p>
          )}
        </div>
      </div>

      {/* Cargo Weight & Checkpoint Spacing */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="load-weight"
            className="mb-1.5 block text-[13px] font-medium text-slate-700"
          >
            Cargo weight (lb)
          </label>
          <input
            id="load-weight"
            type="number"
            min={1}
            max={120000}
            step={500}
            {...register('loadWeightLb', { valueAsNumber: true })}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-900 tabular-nums transition hover:border-slate-300 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/15"
          />
          {errors.loadWeightLb && (
            <p className="mt-1.5 text-xs font-medium text-red-600">
              {errors.loadWeightLb.message}
            </p>
          )}
        </div>

        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-slate-700">
            Checkpoint spacing
          </span>
          <div className="grid h-10 grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-1">
            {([10, 25, 50] as const).map((interval) => (
              <button
                key={interval}
                type="button"
                onClick={() =>
                  setValue('checkpointIntervalMiles', interval, { shouldValidate: true })
                }
                className={`rounded-md text-xs font-medium tabular-nums transition ${
                  checkpointInterval === interval
                    ? 'bg-white font-semibold text-slate-950 shadow-panel'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {interval} mi
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-2.5 pt-1">
        <button
          type="submit"
          disabled={!isValid || isSubmitting}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#0D9488] px-4 text-[13px] font-semibold text-white shadow-panel transition hover:bg-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0D9488] focus:ring-offset-1 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{isSubmitting ? 'Analyzing routes...' : 'Analyze routes'}</span>
        </button>

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Up to 3 truck corridors</span>
          <button
            type="button"
            onClick={handleLoadExample}
            disabled={isSubmitting}
            className="font-semibold text-[#0D9488] transition hover:text-[#0F766E] disabled:opacity-50"
          >
            Load example trip (Chicago → Detroit)
          </button>
        </div>
      </div>
    </form>
  );
}
