type Details = { url: string; firstAuthAttempt?: boolean };
type Auth = { isProxy: boolean; host: string; port: number };

function parse(url: string | undefined): URL | null {
  try { return url ? new URL(url) : null; } catch { return null; }
}

/**
 * Describes a server's sign-in request, or returns null when it must not be shown.
 * Only the page itself may ask, so an image or frame from another site cannot pose as the page.
 */
export function signInRequest(details: Details, auth: Auth, pages: (string | undefined)[]): { url: string; message: string } | null {
  const target = parse(details.url);
  if (!target) return null;
  const retry = details.firstAuthAttempt === false ? 'That user name or password didn’t work. ' : '';
  if (auth.isProxy) {
    // The proxy has its own address. Its password is not for the site in the address bar.
    return { url: `http://${auth.host}:${auth.port}/`, message: `${retry}Your network’s proxy needs a user name and password.` };
  }
  if (!pages.some((page) => parse(page)?.host === target.host)) return null;
  const secure = target.protocol === 'https:' || /(^|\.)localhost$|^127\.0\.0\.1$|^\[::1\]$/.test(target.hostname);
  return {
    url: details.url,
    message: `${retry}${secure ? 'This site needs a user name and password.' : 'Your connection to this site isn’t private, so others on the network could read your password.'}`,
  };
}
