export interface TopSite {
  host: string;
  url: string;
  pinned: boolean;
}

export const TOP_SITES_LIMIT = 8;
const DAY = 24 * 60 * 60 * 1000;

/** The site an address belongs to, or null for anything that is not a website. */
function siteOf(url: string): { host: string; url: string } | null {
  try {
    const { protocol, host, origin } = new URL(url);
    return /^https?:$/.test(protocol) && host ? { host: host.replace(/^www\./, ''), url: `${origin}/` } : null;
  } catch {
    return null;
  }
}

/** Pinned sites are kept as home page addresses and removed sites as hosts. */
export function normalizePinnedSites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const urls = value.map((item) => typeof item === 'string' ? siteOf(item)?.url : undefined).filter((url) => url !== undefined);
  return [...new Set(urls)].slice(0, TOP_SITES_LIMIT);
}

export function normalizeRemovedSites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const hosts = value.map((item) => typeof item === 'string' ? siteOf(`https://${item}`)?.host : undefined).filter((host) => host !== undefined);
  return [...new Set(hosts)].slice(-200);
}

/** Pinned sites first, then the sites visited most, with recent visits counting for more. */
export function topSites(
  visits: readonly { url: string; visitedAt: number }[],
  pinned: readonly string[],
  removed: readonly string[],
  now = Date.now(),
): TopSite[] {
  const result = pinned.flatMap((url) => {
    const site = siteOf(url);
    return site ? [{ ...site, pinned: true }] : [];
  });
  const skip = new Set([...removed, ...result.map((site) => site.host)]);
  const sites = new Map<string, { url: string; score: number; latest: number }>();
  for (const visit of visits) {
    const site = siteOf(visit.url);
    if (!site || skip.has(site.host)) continue;
    const entry = sites.get(site.host) ?? { url: site.url, score: 0, latest: 0 };
    entry.score += 1 / (1 + Math.max(0, now - visit.visitedAt) / (7 * DAY));
    if (visit.visitedAt >= entry.latest) {
      entry.latest = visit.visitedAt;
      entry.url = site.url;
    }
    sites.set(site.host, entry);
  }
  const visited = [...sites].sort(([, a], [, b]) => b.score - a.score || b.latest - a.latest)
    .map(([host, { url }]) => ({ host, url, pinned: false }));
  return [...result, ...visited].slice(0, TOP_SITES_LIMIT);
}
