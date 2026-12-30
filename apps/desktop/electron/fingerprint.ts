import { ipcMain, type Session, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fingerprintSeed } from './fingerprintPolicy.ts';
import { findUnprotectedSite, fingerprintHost, normalizeFingerprintSites } from './fingerprintSites.ts';

type Guard = { secret: string; script: string | null; windows: Map<number, string[]> };

/** Makes websites see less about this computer. While it is off, nothing is loaded into pages. */
export function setupFingerprintProtection(): void {
  const guards = new WeakMap<Session, Guard>();

  const sync = (ses: Session, guard: Guard) => {
    if (guard.windows.size && !guard.script) {
      guard.script = ses.registerPreloadScript({ type: 'frame', filePath: path.join(import.meta.dirname, 'fingerprintGuard.cjs') });
    } else if (!guard.windows.size && guard.script) {
      ses.unregisterPreloadScript(guard.script);
      guard.script = null;
    }
  };

  ipcMain.handle('fingerprint-update', (event, enabled: unknown, offSites: unknown) => {
    const host = event.sender;
    const ses = host.session;
    if (host.getType() !== 'window') return;
    const guard = guards.get(ses) ?? { secret: randomUUID(), script: null, windows: new Map() };
    if (!guards.has(ses)) guards.set(ses, guard);
    const { id } = host;
    const remove = () => { guard.windows.delete(id); sync(ses, guard); };
    if (enabled !== true) return remove();
    if (!guard.windows.has(id)) host.once('destroyed', remove);
    guard.windows.set(id, normalizeFingerprintSites(offSites));
    sync(ses, guard);
  });

  ipcMain.on('fingerprint-seed', (event) => {
    let seed = 0;
    try {
      const page: WebContents = event.sender;
      const guard = guards.get(page.session);
      const offSites = page.hostWebContents && guard?.windows.get(page.hostWebContents.id);
      const url = event.senderFrame?.top?.url ?? '';
      const host = fingerprintHost(url);
      if (guard && offSites && host && !findUnprotectedSite(url, offSites)) seed = fingerprintSeed(guard.secret, host);
    } catch { /* The frame is gone. */ }
    event.returnValue = seed; // Sent as soon as it is set, so only once.
  });
}
