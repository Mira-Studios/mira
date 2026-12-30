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
