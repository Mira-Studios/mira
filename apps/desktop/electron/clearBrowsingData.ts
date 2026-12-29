import { app, BrowserWindow, ipcMain, session, type IpcMainInvokeEvent } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { historyRangeStart, normalizeClearableData, type ClearableData } from './clearDataPolicy.ts';

export interface ClearBrowsingDataOptions {
  /** Where Mira's own pages run. Their settings and bookmarks share the session with every site. */
  ownOrigins: string[];
  clearHistory: (since: number) => Promise<void>;
  isPrivate: (event: IpcMainInvokeEvent) => boolean;
}

/** Call before the first window opens, so data that must not outlive a session is never used again. */
export async function setupClearBrowsingData({ ownOrigins, clearHistory, isPrivate }: ClearBrowsingDataOptions): Promise<void> {
  const file = path.join(app.getPath('userData'), 'clear-data.v1.json');
  let onExit: ClearableData[] = [];
  let unfinished = false;
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    onExit = normalizeClearableData(saved.onExit);
    unfinished = saved.unfinished === true;
  } catch { /* Nothing chosen yet. */ }
  const save = () => writeFileSync(file, JSON.stringify({ onExit, unfinished }));

  const clear = async (types: ClearableData[], since: number) => {
    const ses = session.defaultSession;
    const work: Promise<unknown>[] = [];
    if (types.includes('history')) work.push(clearHistory(since));
    if (types.includes('sites')) {
      work.push(ses.clearData({
        dataTypes: ['backgroundFetch', 'cookies', 'fileSystems', 'indexedDB', 'localStorage', 'serviceWorkers'],
        excludeOrigins: ownOrigins,
      }), ses.clearStorageData({ storages: ['cachestorage'] })); // Mira's own pages do not use this one.
    }
    if (types.includes('cache')) work.push(ses.clearCache(), ses.clearCodeCaches({ urls: [] }));
    const failed = (await Promise.allSettled(work)).find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  };

  // Mira crashed or was forced to close last time.
  if (unfinished && onExit.length) await clear(onExit, -Infinity).catch(() => undefined);
  unfinished = onExit.length > 0;
  if (unfinished) save();

  let finishing = false;
  // Every window has closed by now, so no page can write anything back.
  app.on('will-quit', (event) => {
    if (!onExit.length) return;
    event.preventDefault();
    if (finishing) return;
    finishing = true;
    const timeout = new Promise<never>((_resolve, reject) => { setTimeout(reject, 10_000); });
    void Promise.race([clear(onExit, -Infinity), timeout])
      .then(() => { unfinished = false; save(); }, () => undefined) // Tried again at the next start.
      .finally(() => app.exit());
  });

  const allowed = (event: IpcMainInvokeEvent) => !isPrivate(event)
    && BrowserWindow.fromWebContents(event.sender)?.webContents === event.sender && event.senderFrame === event.sender.mainFrame;
  ipcMain.handle('clear-data-now', async (event, types: unknown, range: unknown) => {
    const since = historyRangeStart(range);
    if (!allowed(event) || since === null) return false;
    await clear(normalizeClearableData(types), since);
    return true;
  });
  ipcMain.handle('clear-data-get-on-exit', (event) => allowed(event) ? onExit : null);
  ipcMain.handle('clear-data-set-on-exit', (event, types: unknown) => {
    if (!allowed(event)) return null;
    onExit = normalizeClearableData(types);
    unfinished = onExit.length > 0;
    save();
    return onExit;
  });
}
