import { format } from 'date-fns';

/**
 * Resolve browser local IANA timezone safely.
 */
export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Format a date/time string in an explicit IANA timezone into an ISO-8601 string with UTC offset.
 * Example: date="2026-12-05", time="08:00", timeZone="America/Chicago" -> "2026-12-05T08:00:00-06:00"
 */
export function buildIsoWithTimezone(dateStr: string, timeStr: string, timeZone: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hour, minute] = timeStr.split(':').map(Number);
  if (!year || !month || !day || Number.isNaN(hour) || Number.isNaN(minute)) {
    throw new Error('Invalid departure date or time.');
  }

  // Approximate UTC instant, then measure zone offset at that instant via Intl
  const approxUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  const offsetMinutes = getTimeZoneOffsetMinutes(approxUtc, timeZone);

  // Refine once in case of DST boundary
  const exactUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0) - offsetMinutes * 60_000;
  const refinedOffsetMinutes = getTimeZoneOffsetMinutes(new Date(exactUtcMs), timeZone);

  const sign = refinedOffsetMinutes >= 0 ? '+' : '-';
  const absMins = Math.abs(refinedOffsetMinutes);
  const offH = String(Math.floor(absMins / 60)).padStart(2, '0');
  const offM = String(absMins % 60).padStart(2, '0');

  return `${dateStr}T${timeStr}:00${sign}${offH}:${offM}`;
}

export function getTimeZoneOffsetMinutes(date: Date, timeZone: string): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const lookup: Record<string, number> = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        lookup[part.type] = Number(part.value);
      }
    }
    const hourVal = lookup.hour === 24 ? 0 : lookup.hour;
    const asUtc = Date.UTC(
      lookup.year,
      lookup.month - 1,
      lookup.day,
      hourVal,
      lookup.minute,
      lookup.second
    );
    return Math.round((asUtc - date.getTime()) / 60_000);
  } catch {
    return 0;
  }
}

export function formatUtcOffsetLabel(timeZone: string, referenceDate: Date = new Date()): string {
  const mins = getTimeZoneOffsetMinutes(referenceDate, timeZone);
  const sign = mins >= 0 ? '+' : '-';
  const abs = Math.abs(mins);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

export function formatTimestampInZone(isoString: string, timeZone?: string | null): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  if (timeZone) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone,
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }).format(date);
    } catch {
      // Fallback below
    }
  }
  return format(date, 'MMM d, h:mm a');
}

export function formatUtcTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(date);
}

export function getDefaultDepartureDateTime(timeZone: string): { date: string; time: string } {
  const target = new Date(Date.now() + 60 * 60 * 1000); // +1 hour from now
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(target);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const hh = map.hour === '24' ? '00' : map.hour;
    return {
      date: `${map.year}-${map.month}-${map.day}`,
      time: `${hh}:${map.minute}`,
    };
  } catch {
    return {
      date: format(target, 'yyyy-MM-dd'),
      time: format(target, 'HH:mm'),
    };
  }
}
