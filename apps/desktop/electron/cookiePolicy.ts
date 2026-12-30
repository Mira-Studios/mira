import fs from 'node:fs';
import type { Cookie, Session } from 'electron';

export const COOKIE_MODES = ['all', 'block-other-sites', 'block-all'] as const;
export type CookieMode = typeof COOKIE_MODES[number];

export function normalizeCookieMode(value: unknown): CookieMode {
  return COOKIE_MODES.find((mode) => mode === value) ?? 'all';
}

/** Chromium only accepts its own cross-site cookie block before it starts, so this reads the choice synchronously. */
export function readCookieMode(appStatePath: string): CookieMode {
  try {
    return normalizeCookieMode(JSON.parse(fs.readFileSync(appStatePath, 'utf8')).cookieMode);
  } catch { return 'all'; }
}

export function withoutHeader<T>(headers: Record<string, T>, name: string): Record<string, T> {
  return Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() !== name));
}

function cookieUrl(cookie: Cookie): string {
  return `${cookie.secure ? 'https' : 'http'}://${(cookie.domain ?? '').replace(/^\./, '')}${cookie.path ?? '/'}`;
}

/**
 * Applies "block all" to sessions. Saved cookies are kept, so turning it off signs people back in.
 * The caller removes them from requests, because a session allows only one listener for that.
 * Private sessions have nothing worth keeping, so their cookies are deleted instead.
 */
export class CookieBlocker {
  private readonly sessions = new Map<Session, { isPrivate: boolean }>();
  private blocking = false;

  add(ses: Session, isPrivate = false) {
    this.sessions.set(ses, { isPrivate });
    ses.cookies.on('changed', (_event, cookie, _cause, removed) => {
      // Scripts can still write cookies directly. Drop them as they appear.
      if (this.blocking && !removed) void ses.cookies.remove(cookieUrl(cookie), cookie.name).catch(() => undefined);
    });
    if (this.blocking) this.listen(ses);
  }

  remove(ses: Session) {
    this.sessions.delete(ses);
  }

  setBlocking(blocking: boolean) {
    if (blocking === this.blocking) return;
    this.blocking = blocking;
    for (const [ses, { isPrivate }] of this.sessions) {
      this.listen(ses);
      if (blocking && isPrivate) void ses.clearStorageData({ storages: ['cookies'] }).catch(() => undefined);
    }
  }

  private listen(ses: Session) {
    if (!this.blocking) { ses.webRequest.onHeadersReceived(null); return; }
    ses.webRequest.onHeadersReceived((details, callback) => {
      callback({ responseHeaders: withoutHeader(details.responseHeaders ?? {}, 'set-cookie') });
    });
  }
}
