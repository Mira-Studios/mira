/** The host of a website address, or null for anything else. */
export function fingerprintHost(url: string): string | null {
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) ? hostname.replace(/^www\./, '').replace(/\.$/, '') || null : null;
  } catch {
    return null;
  }
}

export function normalizeFingerprintSites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const hosts = value.map((item) => typeof item === 'string' ? fingerprintHost(`https://${item}`) : null)
    .filter((host) => host !== null);
  return [...new Set(hosts)].sort();
}

/** The entry that leaves a page unprotected, which may be the site it belongs to. */
export function findUnprotectedSite(url: string, sites: readonly string[]): string | undefined {
  const host = fingerprintHost(url);
  return host ? sites.find((site) => host === site || host.endsWith(`.${site}`)) : undefined;
}
