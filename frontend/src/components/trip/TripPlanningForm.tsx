import { Clock, Compass, Loader2, Scale, Sparkles } from 'lucide-react';
import { useEffect, useMemo } from 'react';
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
}

export function TripPlanningForm({ onSubmitTrip, isSubmitting }: TripPlanningFormProps) {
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
  const checkpointInterval = watch('checkpointIntervalMiles');
  const inferredTimezone = origin?.timezone || browserTz;

  const tzOffsetLabel = useMemo(
    () => origin?.utc_offset ? `UTC${origin.utc_offset}` : formatUtcOffsetLabel(inferredTimezone),
    [origin?.utc_offset, inferredTimezone]
  );

  // Sync default departure date/time when origin timezone changes and user hasn't customized? Keep user edits intact.
  useEffect(() => {
    // Intentionally preserve user-entered date/time when origin changes.
  }, [inferredTimezone]);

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

  return (
    <form onSubmit={handleSubmit(onValidSubmit)} className="space-y-3.5" noValidate>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">Trip Parameters</h2>
        <button
          type="button"
          onClick={handleLoadExample}
          disabled={isSubmitting}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
        >
          <Sparkles className="h-3 w-3 text-blue-600" aria-hidden="true" />
          Load Example Trip
        </button>
      </div>

      <AddressAutocomplete
        id="origin-input"
        label="Origin"
        placeholder="e.g. Chicago, IL"
        selected={origin as GeocodingResult | null}
        onSelect={(loc) => setValue('origin', loc, { shouldValidate: true })}
        error={errors.origin?.message}
      />

      <AddressAutocomplete
        id="destination-input"
        label="Destination"
        placeholder="e.g. Detroit, MI"
        selected={destination as GeocodingResult | null}
        onSelect={(loc) => setValue('destination', loc, { shouldValidate: true })}
        error={errors.destination?.message}
      />

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label htmlFor="departure-date" className="mb-1 block text-xs font-semibold text-slate-700">
            Departure Date
          </label>
          <input
            id="departure-date"
            type="date"
            {...register('departureDate')}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
          {errors.departureDate && (
            <p className="mt-1 text-xs text-red-600">{errors.departureDate.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="departure-time" className="mb-1 block text-xs font-semibold text-slate-700">
            Departure Time
          </label>
          <input
            id="departure-time"
            type="time"
            {...register('departureTime')}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
          {errors.departureTime && (
            <p className="mt-1 text-xs text-red-600">{errors.departureTime.message}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
        <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <span>
          Departure Timezone:{' '}
          <strong className="font-semibold text-slate-800">{inferredTimezone}</strong>{' '}
          <span className="text-slate-500">({tzOffsetLabel})</span>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label htmlFor="load-weight" className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
            <Scale className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>Cargo Weight (lb)</span>
          </label>
          <input
            id="load-weight"
            type="number"
            min={1}
            max={120000}
            step={500}
            {...register('loadWeightLb', { valueAsNumber: true })}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
          {errors.loadWeightLb && (
            <p className="mt-1 text-xs text-red-600">{errors.loadWeightLb.message}</p>
          )}
        </div>

        <div>
          <span className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
            <Compass className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>Checkpoints</span>
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {([10, 25, 50] as const).map((interval) => (
              <button
                key={interval}
                type="button"
                onClick={() =>
                  setValue('checkpointIntervalMiles', interval, { shouldValidate: true })
                }
                className={`rounded-md py-1.5 text-xs font-semibold transition ${
                  checkpointInterval === interval
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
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
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 disabled:cursor-not-allowed disabled:bg-blue-400"
      >
        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{isSubmitting ? 'Analyzing Routes & Weather...' : 'Analyze Routes'}</span>
      </button>
    </form>
  );
}
