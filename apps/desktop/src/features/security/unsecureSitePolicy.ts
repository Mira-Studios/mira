const UNSECURE_SITE_ALLOWED_PREFIX = 'mira.unsecure-site.allowed.';
const UNSECURE_SITE_BYPASS_ONCE_PREFIX = 'mira.unsecure-site.bypass-once.';
const UNSECURE_SITE_PENDING_HTTPS_UPGRADE_PREFIX = 'mira.unsecure-site.pending-https-upgrade.';

function normalizeSchemeUrl(url: string): URL | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function normalizeUnsecureSiteScope(url: string): string | null {
  const parsed = normalizeSchemeUrl(url);
  if (!parsed) return null;

  const hostname = parsed.hostname.trim().toLowerCase();
  if (!hostname) return null;
  const port = parsed.port.trim();
  return port ? `${hostname}:${port}` : hostname;
}

function normalizeAbsoluteSiteUrl(url: string): string | null {
  const parsed = normalizeSchemeUrl(url);
  if (!parsed) return null;
  return parsed.toString();
}

function getAllowedSiteKey(url: string): string | null {
  const scope = normalizeUnsecureSiteScope(url);
  if (!scope) return null;
  return `${UNSECURE_SITE_ALLOWED_PREFIX}${scope}`;
}

function getBypassOnceKey(url: string): string | null {
  const normalizedUrl = normalizeAbsoluteSiteUrl(url);
  if (!normalizedUrl) return null;
  return `${UNSECURE_SITE_BYPASS_ONCE_PREFIX}${normalizedUrl}`;
}

function getPendingHttpsUpgradeKey(httpsUrl: string): string | null {
  const normalizedUrl = normalizeAbsoluteSiteUrl(httpsUrl);
  if (!normalizedUrl) return null;
  return `${UNSECURE_SITE_PENDING_HTTPS_UPGRADE_PREFIX}${normalizedUrl}`;
}

export function isUnsecureSiteAllowed(url: string): boolean {
  const key = getAllowedSiteKey(url);
  if (!key) return false;
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function allowUnsecureSite(url: string): void {
  const key = getAllowedSiteKey(url);
  if (!key) return;
  try {
    localStorage.setItem(key, '1');
  } catch {
    // Ignore storage failures.
  }
}

export function markUnsecureSiteBypassOnce(url: string): void {
  const key = getBypassOnceKey(url);
  if (!key) return;
  try {
    sessionStorage.setItem(key, '1');
  } catch {
    // Ignore storage failures.
  }
}

export function consumeUnsecureSiteBypassOnce(url: string): boolean {
  const key = getBypassOnceKey(url);
  if (!key) return false;
  try {
    if (sessionStorage.getItem(key) !== '1') return false;
    sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function markPendingHttpsUpgrade(httpUrl: string, httpsUrl: string): void {
  const pendingKey = getPendingHttpsUpgradeKey(httpsUrl);
  const normalizedHttpUrl = normalizeAbsoluteSiteUrl(httpUrl);
  if (!pendingKey || !normalizedHttpUrl) return;
  try {
    sessionStorage.setItem(pendingKey, normalizedHttpUrl);
  } catch {
    // Ignore storage failures.
  }
}

export function consumePendingHttpsUpgradeHttpUrl(httpsUrl: string): string | null {
  const pendingKey = getPendingHttpsUpgradeKey(httpsUrl);
  if (!pendingKey) return null;
  try {
    const value = sessionStorage.getItem(pendingKey);
    if (!value) return null;
    sessionStorage.removeItem(pendingKey);
    const normalizedHttpUrl = normalizeAbsoluteSiteUrl(value);
    return normalizedHttpUrl && normalizedHttpUrl.toLowerCase().startsWith('http://')
      ? normalizedHttpUrl
      : null;
  } catch {
    return null;
  }
}

/** Local servers rarely have a certificate, and their traffic never leaves this device. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(?:\.\d+){3}$/.test(host);
}

/** Upgrade a typed address to HTTPS, remembering HTTP in case the site does not support it. */
export function upgradeTypedAddress(input: string, url: string): string {
  if (/^http:/i.test(url)) {
    const httpsUrl = toHttpsUrlFromHttp(url);
    if (!httpsUrl) return url;
    markPendingHttpsUpgrade(url, httpsUrl);
    return httpsUrl;
  }
  if (/^https:/i.test(url) && !/^https:/i.test(input.trim())) {
    markPendingHttpsUpgrade(url.replace(/^https:/i, 'http:'), url);
  }
  return url;
}

/** Failures that suggest the site is up but does not serve HTTPS properly. */
export function isHttpsUpgradeFailure({ errorCode, errorDescription = '' }: {
  errorCode: number; errorDescription?: string;
}): boolean {
  // Connection closed, reset, refused, failed, SSL protocol error, timed out.
  return [-100, -101, -102, -104, -107, -118].includes(errorCode)
    || (errorCode <= -200 && errorCode > -300) // Certificate errors.
    || /ERR_(SSL|CERT)_/i.test(errorDescription);
}

export function toHttpsUrlFromHttp(url: string): string | null {
  const parsed = normalizeSchemeUrl(url);
  if (!parsed || parsed.protocol.toLowerCase() !== 'http:' || isLoopbackHost(parsed.hostname)) return null;
  parsed.protocol = 'https:';
  return parsed.toString();
}
