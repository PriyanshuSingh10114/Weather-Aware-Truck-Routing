import { ArrowRight, Clock, Edit3, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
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
  exampleAutoRunCount?: number;
}

export function TripPlanningForm({
  onSubmitTrip,
  isSubmitting,
  isCollapsed = false,
  onExpand,
  exampleAutoRunCount = 0,
}: TripPlanningFormProps) {
  const browserTz = useMemo(() => getBrowserTimezone(), []);
  const defaultDt = useMemo(() => getDefaultDepartureDateTime(browserTz), [browserTz]);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<TripFormValues>({
    resolver: tripFormResolver,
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
  const inferredTimezone = origin?.timezone || browserTz;

  const tzOffsetLabel = useMemo(
    () => (origin?.utc_offset ? `UTC${origin.utc_offset}` : formatUtcOffsetLabel(inferredTimezone)),
    [origin?.utc_offset, inferredTimezone]
  );

  const lastAutoRunRef = useRef(0);

  const applyExampleValues = () => {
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
    return { nextDt, exampleTz };
  };

  const handleLoadExample = () => {
    applyExampleValues();
  };

  useEffect(() => {
    if (exampleAutoRunCount > lastAutoRunRef.current) {
      lastAutoRunRef.current = exampleAutoRunCount;
      const { nextDt, exampleTz } = applyExampleValues();
      onSubmitTrip(
        {
          origin: {
            label: EXAMPLE_TRIP.origin.label,
            latitude: EXAMPLE_TRIP.origin.latitude,
            longitude: EXAMPLE_TRIP.origin.longitude,
            timezone: exampleTz,
          },
          destination: {
            label: EXAMPLE_TRIP.destination.label,
            latitude: EXAMPLE_TRIP.destination.latitude,
            longitude: EXAMPLE_TRIP.destination.longitude,
            timezone: EXAMPLE_TRIP.destination.timezone,
          },
          departure_at: buildIsoWithTimezone(nextDt.date, nextDt.time, exampleTz),
          load_weight_lb: EXAMPLE_TRIP.loadWeightLb,
          checkpoint_interval_miles: EXAMPLE_TRIP.checkpointIntervalMiles,
        },
        exampleTz
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exampleAutoRunCount]);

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
      <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#101C2C]">
              <span className="truncate">{origin.city || origin.label}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" aria-hidden="true" />
              <span className="truncate">{destination.city || destination.label}</span>
            </div>
            <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
              {Number(loadWeight || 0).toLocaleString('en-US')} lb cargo · {checkpointInterval} mi
              intervals · {inferredTimezone}
            </p>
          </div>
          <button
            type="button"
            onClick={onExpand}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#101C2C] transition hover:border-[#CBD5E1] hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          >
            <Edit3 className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
            <span>Edit Trip</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onValidSubmit)} className="space-y-3" noValidate>
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-semibold tracking-tight text-[#101C2C]">Route Planner</h2>
        <button
          type="button"
          onClick={handleLoadExample}
          disabled={isSubmitting}
          className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-[#101C2C] transition hover:border-[#0D9488]/40 hover:bg-[#F0FDFA] hover:text-[#0F766E] disabled:opacity-50"
        >
          <Sparkles className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
          <span>Load Example Trip</span>
        </button>
      </div>

      {/* Connected Origin / Destination Inputs */}
      <div className="relative space-y-2.5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-[16px] top-[34px] bottom-[22px] z-10 w-px border-l border-dashed border-slate-300"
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

      {/* Departure Schedule & Origin-Local Timezone */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label
            htmlFor="departure-date"
            className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#64748B]"
          >
            Departure Date
          </label>
          <input
            id="departure-date"
            type="date"
            {...register('departureDate')}
            className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[13px] text-[#0F172A] tabular-nums transition hover:border-[#CBD5E1] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
          />
          {errors.departureDate && (
            <p className="mt-1 text-[11px] font-medium text-red-600">
              {errors.departureDate.message}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="departure-time"
            className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#64748B]"
          >
            Departure Time
          </label>
          <input
            id="departure-time"
            type="time"
            {...register('departureTime')}
            className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[13px] text-[#0F172A] tabular-nums transition hover:border-[#CBD5E1] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
          />
          {errors.departureTime && (
            <p className="mt-1 text-[11px] font-medium text-red-600">
              {errors.departureTime.message}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] text-[#64748B]">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
          <span>Origin local time</span>
        </span>
        <span className="font-medium text-[#101C2C]">
          {inferredTimezone} <span className="text-[#64748B]">({tzOffsetLabel})</span>
        </span>
      </div>

      {/* Cargo Weight & Checkpoint Sampling */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label
            htmlFor="load-weight"
            className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#64748B]"
          >
            Cargo Weight (lb)
          </label>
          <input
            id="load-weight"
            type="number"
            min={1}
            max={120000}
            step={500}
            {...register('loadWeightLb', { valueAsNumber: true })}
            className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[13px] text-[#0F172A] tabular-nums transition hover:border-[#CBD5E1] focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
          />
          {errors.loadWeightLb && (
            <p className="mt-1 text-[11px] font-medium text-red-600">
              {errors.loadWeightLb.message}
            </p>
          )}
        </div>

        <div>
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Checkpoints
          </span>
          <div className="grid h-9 grid-cols-3 gap-0.5 rounded-lg border border-[#E2E8F0] bg-slate-100 p-0.5">
            {([10, 25, 50] as const).map((interval) => (
              <button
                key={interval}
                type="button"
                onClick={() =>
                  setValue('checkpointIntervalMiles', interval, { shouldValidate: true })
                }
                className={`rounded-md text-xs font-medium tabular-nums transition ${
                  checkpointInterval === interval
                    ? 'bg-white font-semibold text-[#101C2C] shadow-panel'
                    : 'text-[#64748B] hover:text-[#101C2C]'
                }`}
              >
                {interval} mi
              </button>
            ))}
          </div>
        </div>
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#0D9488] px-4 text-[13px] font-semibold text-white shadow-panel transition hover:bg-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0D9488] focus:ring-offset-1 disabled:cursor-not-allowed disabled:bg-teal-600/60"
      >
        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{isSubmitting ? 'Analyzing Weather & Routes...' : 'Analyze Routes'}</span>
      </button>
    </form>
  );
}
