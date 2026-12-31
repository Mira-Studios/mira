/** The host of a typed address, or null when it is not a website. */
export function siteHost(value: string): string | null {
  const text = value.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
    return host.includes('.') || host === 'localhost' || host.startsWith('[') ? host : null;
  } catch {
    return null;
  }
}

export function normalizeAwakeSites(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const hosts = value.map((item) => typeof item === 'string' ? siteHost(item) : null).filter((host) => host !== null);
  return [...new Set(hosts)].sort();
}

/** Whether a tab's site, or the site it belongs to, should never sleep. */
export function isAwakeSite(url: string, sites: readonly string[]): boolean {
  if (!sites.length || !/^https?:/i.test(url)) return false;
  const host = siteHost(url);
  return !!host && sites.some((site) => host === site || host.endsWith(`.${site}`));
}
