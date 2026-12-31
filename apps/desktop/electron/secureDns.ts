import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeSecureDns, resolverOptions, type SecureDnsSettings } from './secureDnsPolicy.ts';

/** Call once the app is ready, before anything uses the network. */
export function setupSecureDns(): void {
  const file = path.join(app.getPath('userData'), 'secure-dns.v1.json');
  let settings: SecureDnsSettings = normalizeSecureDns(null);
  try { settings = normalizeSecureDns(JSON.parse(readFileSync(file, 'utf8'))); } catch { /* Nothing chosen yet. */ }
  const apply = () => app.configureHostResolver(resolverOptions(settings));
  // Chromium already starts in automatic mode.
  if (settings.provider !== 'automatic') apply();

  const allowed = (event: IpcMainInvokeEvent) =>
    BrowserWindow.fromWebContents(event.sender)?.webContents === event.sender && event.senderFrame === event.sender.mainFrame;
  ipcMain.handle('secure-dns-get', (event) => allowed(event) ? settings : null);
  ipcMain.handle('secure-dns-set', (event, value: unknown) => {
    if (!allowed(event)) return null;
    const next = normalizeSecureDns(value);
    writeFileSync(file, JSON.stringify(next));
    settings = next;
    apply();
    return settings;
  });
}
