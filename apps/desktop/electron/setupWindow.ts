import { app, BrowserWindow } from 'electron';
import path from 'node:path';

export const setupWindows = new WeakSet<BrowserWindow>();

export function createUpdateProgressWindow(location?: string, replace = false) {
  const win = new BrowserWindow({
    width: 460, height: 260, resizable: false, maximizable: false,
    show: false, frame: false, title: location ? 'Mira Setup' : 'Updating Mira',
    backgroundColor: '#19191c',
    webPreferences: {
      preload: path.join(import.meta.dirname, 'setupPreload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
    },
  });
  setupWindows.add(win);
  let busy = !location;
  let message = 'Preparing your update…';
  win.on('close', event => { if (busy) event.preventDefault(); });
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.ipc.on('setup-action', (_, action) => {
    if (!busy && action === 'close') win.close();
  });
  const render = (state: object) => {
    if (!win.isDestroyed()) win.webContents.send('setup-state', { version: location ? app.getVersion() : 'Updating', busy, ...state });
  };
  const ready = win.loadFile(path.join(import.meta.dirname, 'setup.html')).then(() => {
    render({ location, message, replace });
    win.show();
  });
  return {
    win, ready,
    setLocation(target: string, existing: boolean) {
      replace = existing;
      render({ location: target, replace });
    },
    async status(text: string, percent?: number) {
      busy = true;
      message = text;
      await ready;
      if (win.isDestroyed()) return;
      win.setProgressBar(percent === undefined ? 2 : percent / 100);
      render({ message, percent, hint: location && !replace ? 'Mira will open when installation finishes.' : 'Mira will reopen automatically when the update finishes.' });
    },
    async done() {
      busy = false;
      if (!win.isDestroyed()) {
        win.setProgressBar(-1);
        render({ message, hint: 'Close this window and try again.' });
      }
    },
    close() { busy = false; if (!win.isDestroyed()) win.destroy(); },
  };
}
