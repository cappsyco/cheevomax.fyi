export function fmt(n: number | null): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toFixed(1);
}

export function pct(value: number | null): string {
  if (value == null) return '—';
  return `${value.toFixed(1)}%`;
}

export function formatPlaytime(minutes: number): string {
  if (minutes <= 0) return 'never played';
  const hours = minutes / 60;
  return hours >= 10 ? `${Math.round(hours)} h` : `${hours.toFixed(1)} h`;
}

export function formatHours(minutes: number): string {
  return Math.round(minutes / 60).toLocaleString();
}
