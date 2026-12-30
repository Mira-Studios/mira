/** The site a page belongs to: its web host without "www.", or null for anything else. */
export function siteOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) ? hostname.replace(/^www\./, '').replace(/\.$/, '') || null : null;
  } catch {
    return null;
  }
}

export function normalizeMutedSites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const sites = value.map((item) => typeof item === 'string' ? siteOf(`https://${item.trim()}`) : null)
    .filter((site): site is string => site !== null);
  return [...new Set(sites)].sort();
}

/** Only the exact site is muted, not its subdomains. */
export function isMutedSite(url: string | undefined, mutedSites: readonly string[]): boolean {
  const site = siteOf(url);
  return site !== null && mutedSites.includes(site);
}

/** A tab is silent when it is muted itself or its site is muted. */
export function isTabSilent(tab: { isMuted?: boolean; url?: string }, mutedSites: readonly string[]): boolean {
  return tab.isMuted === true || isMutedSite(tab.url, mutedSites);
}
