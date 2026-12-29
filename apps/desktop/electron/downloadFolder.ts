import { app, BrowserWindow, dialog, ipcMain, type DownloadItem, type IpcMainInvokeEvent } from 'electron';
import { accessSync, constants, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { freeDownloadPath, normalizeDownloadSettings, type DownloadSettings } from './downloadFolderPolicy.ts';

let settings: DownloadSettings = { ask: true, folder: null };
const askFor = new Set<string>();
const reserved = new Set<string>();
const settingsFile = () => path.join(app.getPath('userData'), 'downloads.v1.json');
const folder = () => settings.folder ?? app.getPath('downloads');

/** "Save as" always asks, even when other downloads go straight to a folder. */
export function askWhereToSave(contentsId: number, url: string): void {
  askFor.add(`${contentsId} ${url}`);
}

/** Saves to the chosen folder. Mira asks as usual when that is off, or the folder is not available. */
export function saveToDownloadFolder(item: DownloadItem, contentsId: number | undefined): void {
  if (askFor.delete(`${contentsId} ${item.getURL()}`) || settings.ask) return;
  const target = folder();
  try {
    if (!statSync(target).isDirectory()) return;
    accessSync(target, constants.W_OK);
  } catch { return; }
  const file = freeDownloadPath(target, item.getFilename(), (candidate) => reserved.has(candidate) || existsSync(candidate));
  // Two downloads with the same name can start before either of them creates its file.
  reserved.add(file);
  item.once('done', () => reserved.delete(file));
  item.setSavePath(file);
}

export function setupDownloadFolder(): void {
  try { settings = normalizeDownloadSettings(JSON.parse(readFileSync(settingsFile(), 'utf8'))); } catch { /* Nothing chosen yet. */ }
  const current = () => ({ ask: settings.ask, folder: folder() });
  const windowFor = (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win?.webContents === event.sender && event.senderFrame === event.sender.mainFrame ? win : null;
  };
  const save = (next: DownloadSettings) => {
    writeFileSync(settingsFile(), JSON.stringify(next));
    settings = next;
  };
  ipcMain.handle('download-folder-get', (event) => windowFor(event) && current());
  ipcMain.handle('download-folder-set-ask', (event, ask: unknown) => {
    if (!windowFor(event)) return null;
    save({ ...settings, ask: ask !== false });
    return current();
  });
  ipcMain.handle('download-folder-choose', async (event) => {
    const win = windowFor(event);
    if (!win) return null;
    const answer = await dialog.showOpenDialog(win, {
      title: 'Choose where to save downloads', defaultPath: folder(), properties: ['openDirectory', 'createDirectory'],
    });
    if (!answer.canceled && answer.filePaths[0]) save({ ...settings, folder: answer.filePaths[0] });
    return current();
  });
}
