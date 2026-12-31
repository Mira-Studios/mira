export type DarkPagesWhen = 'always' | 'evening' | 'system';

/** A 'HH:MM' time, or the fallback for anything else. */
export function normalizeTime(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Whether a scheduled span covers this time. It may cross midnight, and from === to means all day. */
export function isDarkTime(now: Date, from: string, to: string): boolean {
  if (from === to) return true;
  const current = now.getHours() * 60 + now.getMinutes();
  const start = minutesOf(from);
  const end = minutesOf(to);
  return start < end ? current >= start && current < end : current >= start || current < end;
}

/** Milliseconds until the next start or end of the span. */
export function msUntilNextChange(now: Date, from: string, to: string): number {
  const untilNext = (time: string) => {
    const next = new Date(now);
    next.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    return next.getTime() - now.getTime();
  };
  return Math.min(untilNext(from), untilNext(to));
}

/** The host of a website address, or null for anything else. */
export function darkPageHost(url: string): string | null {
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) ? hostname.replace(/^www\./, '').replace(/\.$/, '') || null : null;
  } catch {
    return null;
  }
}

export function normalizeLightSites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const hosts = value.map((item) => typeof item === 'string' ? darkPageHost(`https://${item}`) : null)
    .filter((host) => host !== null);
  return [...new Set(hosts)].sort();
}

/** The entry that keeps a page light, which may be the site it belongs to. */
export function findLightSite(url: string, lightSites: readonly string[]): string | undefined {
  const host = darkPageHost(url);
  return host ? lightSites.find((site) => host === site || host.endsWith(`.${site}`)) : undefined;
}
