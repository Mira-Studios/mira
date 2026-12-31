import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Cookie, Session, WebContents } from 'electron';
import { listLocalStorage } from './localStorageIndex.ts';

export interface SiteData { origin: string; cookieCount: number; storageBytes: number }

/** Everything a site can store except cookies, which are deleted by domain. */
const SITE_STORAGES = ['filesystem', 'indexdb', 'localstorage', 'serviceworkers', 'cachestorage'] as const;

export function cookieHost(cookie: Pick<Cookie, 'domain'>): string {
  return (cookie.domain ?? '').replace(/^\./, '').toLowerCase();
}

/** The web origin that owns a storage key. Partitioned keys add their top-level site after `^`. */
export function storageKeyOrigin(key: string): string | null {
  try {
    const url = new URL(key.split('^', 1)[0]);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

function listQuotaOrigins(directory: string): string[] {
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(path.join(directory, 'WebStorage', 'QuotaManager'), { readOnly: true });
    return database.prepare('SELECT DISTINCT storage_key FROM buckets').all().map((row) => String(row.storage_key));
  } catch {
    return []; // Nothing stored yet, or Chromium is writing.
  } finally {
    database?.close();
  }
}

/** IndexedDB, cache storage and service worker bytes, as Chromium counts them. */
async function measureOrigins(contents: WebContents, origins: Iterable<string>): Promise<Map<string, number>> {
  const usage = new Map<string, number>();
  const { debugger: client } = contents;
  const attached = client.isAttached();
  try {
    if (!attached) client.attach('1.3');
    await Promise.all([...origins].map(async (origin) => {
      try {
        const result = await client.sendCommand('Storage.getUsageAndQuota', { origin }) as { usage?: number };
        usage.set(origin, result.usage ?? 0);
      } catch { /* The site is still listed. */ }
    }));
  } catch { /* Sizes are optional. */ }
  finally {
    if (!attached && !contents.isDestroyed() && client.isAttached()) client.detach();
  }
  return usage;
}

/**
 * Storage sizes by web origin. Mira keeps its own settings and bookmarks in the same session,
 * so the browser's pages are never included.
 */
async function listStorageOrigins(ses: Session, contents: WebContents): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  if (!ses.storagePath) return sizes; // Private data never reaches the disk.
  const ownOrigin = storageKeyOrigin(contents.getURL());
  ses.flushStorageData();
  const local = await listLocalStorage(path.join(ses.storagePath, 'Local Storage', 'leveldb'));
  const quota = new Set(listQuotaOrigins(ses.storagePath).flatMap((key) => storageKeyOrigin(key) ?? []));
  for (const [origin, bytes] of await measureOrigins(contents, quota)) sizes.set(origin, bytes);
  for (const [key, bytes] of local) {
    const origin = storageKeyOrigin(key);
    if (origin) sizes.set(origin, (sizes.get(origin) ?? 0) + bytes);
  }
  if (ownOrigin) sizes.delete(ownOrigin);
  // An empty record can outlive the data it described.
  for (const [origin, bytes] of sizes) if (!bytes) sizes.delete(origin);
  return sizes;
}

export async function listSiteData(ses: Session, contents: WebContents): Promise<SiteData[]> {
  const sites = new Map<string, SiteData>();
  const site = (origin: string) => {
    let entry = sites.get(origin);
    if (!entry) sites.set(origin, entry = { origin, cookieCount: 0, storageBytes: 0 });
    return entry;
  };
  const [cookies, storage] = await Promise.all([ses.cookies.get({}), listStorageOrigins(ses, contents)]);
  for (const cookie of cookies) site(cookieHost(cookie)).cookieCount++;
  for (const [origin, bytes] of storage) site(new URL(origin).hostname).storageBytes += bytes;
  return [...sites.values()].sort((a, b) => a.origin.localeCompare(b.origin));
}

/** Deletes cookies and storage for one host, or for every site when no host is given. */
export async function deleteSiteData(ses: Session, contents: WebContents, host?: string): Promise<void> {
  const [cookies, storage] = await Promise.all([ses.cookies.get({}), listStorageOrigins(ses, contents)]);
  const wanted = (value: string) => host === undefined || value === host.toLowerCase();
  await Promise.all(cookies.filter((cookie) => wanted(cookieHost(cookie))).map((cookie) =>
    ses.cookies.remove(`http${cookie.secure ? 's' : ''}://${cookieHost(cookie)}${cookie.path ?? '/'}`, cookie.name)));
  // Always per origin. Clearing the whole session would also erase Mira's settings and bookmarks.
  for (const origin of storage.keys()) {
    if (wanted(new URL(origin).hostname)) await ses.clearStorageData({ origin, storages: [...SITE_STORAGES] });
  }
}
