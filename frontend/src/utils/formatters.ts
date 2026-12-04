export function formatDuration(seconds: number): string {
  const totalMins = Math.max(0, Math.round(seconds / 60));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatDurationDelta(deltaSeconds: number): string {
  const absMins = Math.round(Math.abs(deltaSeconds) / 60);
  if (absMins === 0) return 'Fastest';
  const hours = Math.floor(absMins / 60);
  const mins = absMins % 60;
  const label = hours === 0 ? `${mins}m` : mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
  return deltaSeconds > 0 ? `+${label} vs fastest` : `-${label} vs fastest`;
}

export function formatMiles(miles: number): string {
  return `${miles.toLocaleString('en-US', {
    minimumFractionDigits: miles < 10 ? 1 : 0,
    maximumFractionDigits: 1,
  })} mi`;
}
