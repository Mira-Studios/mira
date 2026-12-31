import { app, BrowserWindow, ipcMain, type Input, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { activeShortcuts, defaultShortcuts, normalizeShortcutChoices, resolveShortcut, shortcutAccelerator, type ShortcutChoices } from './shortcutPolicy.ts';

const isMac = process.platform === 'darwin';

/** Applies the shortcuts people chose on top of Mira's defaults. Without choices it does nothing. */
export function createShortcuts({ isBrowserWindow, run, changed }: {
  isBrowserWindow: (win: BrowserWindow) => boolean;
  run: (win: BrowserWindow, action: string) => void;
  changed: () => void;
}) {
  const file = () => path.join(app.getPath('userData'), 'shortcuts.v1.json');
  let choices: ShortcutChoices = {};
  const recording = new WeakSet<WebContents>();
  const ignoringMenu = new WeakSet<WebContents>();
  const ignoreMenu = (contents: WebContents, ignore: boolean) => {
    if (ignoringMenu.has(contents) === ignore) return;
    if (ignore) ignoringMenu.add(contents); else ignoringMenu.delete(contents);
    contents.setIgnoreMenuShortcuts(ignore);
  };

  return {
    setup() {
      try { choices = normalizeShortcutChoices(JSON.parse(readFileSync(file(), 'utf8')), isMac); } catch { /* Nothing chosen yet. */ }
      const allowed = (event: IpcMainInvokeEvent) =>
        BrowserWindow.fromWebContents(event.sender)?.webContents === event.sender && event.senderFrame === event.sender.mainFrame;
      ipcMain.handle('shortcuts-get', (event) => allowed(event) ? choices : {});
      ipcMain.handle('shortcuts-set', (event, value: unknown) => {
        if (!allowed(event)) return choices;
        const next = normalizeShortcutChoices(value, isMac);
        writeFileSync(file(), JSON.stringify(next));
        choices = next;
        changed();
        for (const win of BrowserWindow.getAllWindows()) win.webContents.send('shortcuts-changed', choices);
        return choices;
      });
      // While a new shortcut is typed, the old ones must not run.
      ipcMain.handle('shortcuts-record', (event, value: unknown) => {
        if (!allowed(event)) return;
        if (value === true) recording.add(event.sender); else recording.delete(event.sender);
        ignoreMenu(event.sender, value === true);
      });
    },
    /** Returns true when the key press is dealt with and Mira's defaults must not run. */
    handle(event: Electron.Event, input: Input, contents: WebContents): boolean {
      if (input.type !== 'keyDown') return false;
      if (recording.has(contents)) return true;
      const win = BrowserWindow.fromWebContents(contents.hostWebContents ?? contents);
      const result = win && isBrowserWindow(win) && Object.keys(choices).length ? resolveShortcut(input, choices, isMac) : null;
      ignoreMenu(contents, result === 'off');
      if (!win || !result) return false;
      if (result === 'off') {
        // A page may use the freed shortcut itself. Mira's own window has no use for it.
        if (contents === win.webContents) event.preventDefault();
        return true;
      }
      event.preventDefault();
      if (!input.isAutoRepeat) run(win, result.action);
      return true;
    },
    /** The accelerator to show in a menu, or undefined when the shortcut is turned off. */
    accelerator(action: string, fallback: string): string | undefined {
      const [active] = activeShortcuts(action, choices, isMac);
      return active === defaultShortcuts(action, isMac)[0] ? fallback : active && shortcutAccelerator(active);
    },
  };
}
