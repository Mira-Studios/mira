/** Sites the user chose to open over HTTP. Kept until the app is closed. */
const allowedHosts = new Set<string>();
/** HTTPS addresses Mira is trying instead of the HTTP one that was asked for. */
const upgradedUrls = new Set<string>();

function hostOf(url: string): string {
  return url.match(/^https?:\/\/([^/?#]+)/i)?.[1].toLowerCase() ?? '';
}

export function allowHttp(url: string): void {
  allowedHosts.add(hostOf(url));
}

export function isHttpAllowed(url: string): boolean {
  return allowedHosts.has(hostOf(url));
}

export function getUnsecureSiteUrl(url: string): string {
  return `mira://errors/unsecure-site?url=${encodeURIComponent(url)}`;
}

/** Returns the HTTPS address to try first, or the warning page if that was already tried. */
export function upgradeToHttps(url: string): string {
  const httpsUrl = url.replace(/^http:/i, 'https:');
  if (upgradedUrls.has(httpsUrl)) {
    upgradedUrls.delete(httpsUrl);
    return getUnsecureSiteUrl(url);
  }
  upgradedUrls.add(httpsUrl);
  return httpsUrl;
}

/** Ends the attempt for an address that loaded or failed. Returns the HTTP address if there was one. */
export function finishUpgrade(url: string): string | null {
  return upgradedUrls.delete(url) ? url.replace(/^https:/i, 'http:') : null;
}
