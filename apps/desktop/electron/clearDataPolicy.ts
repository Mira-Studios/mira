export const CLEARABLE_DATA = [
  { id: 'history', label: 'History' },
  { id: 'sites', label: 'Cookies and site data' },
  { id: 'cache', label: 'Cached files' },
] as const;
export type ClearableData = typeof CLEARABLE_DATA[number]['id'];

const HOUR_MS = 60 * 60 * 1000;
/** Chromium does not say when a cookie or cached file was saved, so ranges only apply to history. */
export const HISTORY_RANGES: ReadonlyArray<{ id: string; label: string; ms: number }> = [
  { id: 'hour', label: 'the last hour', ms: HOUR_MS },
  { id: 'day', label: 'the last 24 hours', ms: 24 * HOUR_MS },
  { id: 'week', label: 'the last 7 days', ms: 7 * 24 * HOUR_MS },
  { id: 'all', label: 'all time', ms: Infinity },
];

export function normalizeClearableData(value: unknown): ClearableData[] {
  return Array.isArray(value) ? CLEARABLE_DATA.map(({ id }) => id).filter((id) => value.includes(id)) : [];
}

/** The moment to clear history from, or null for a range Mira does not know. */
export function historyRangeStart(range: unknown, now = Date.now()): number | null {
  const match = HISTORY_RANGES.find(({ id }) => id === range);
  return match ? now - match.ms : null;
}
