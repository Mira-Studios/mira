// Only loaded by profiles.integration.ts from an isolated temporary app.
import './backgroundWindows.electron.ts';
import { app, BrowserWindow, dialog, session, Menu, webContents, ipcMain, safeStorage, systemPreferences } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const directory = process.env.MIRA_PROFILE_TEST_CONTROL!;
// Suites read a reply as soon as it exists, so it must never appear half-written.
const reply = (name: string, value: unknown) => {
  const file = path.join(directory, name);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value));
  fs.renameSync(`${file}.tmp`, file);
};
{
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, listener) => handle(channel,
    channel === 'getting-started-claim' && process.env.MIRA_GETTING_STARTED_TEST !== '1' ? () => false :
    channel === 'browser-import-detect' && process.env.MIRA_GETTING_STARTED_TEST === '1' ? async (...args) => { await delay(200); return listener(...args); } : listener);
}
const id =
  process.argv.find((arg) => arg.startsWith('--mira-profile='))?.slice('--mira-profile='.length) ??
  'default';
const renderer = fileURLToPath(new URL('../dist/index.html', import.meta.url));
type PermissionHandler = NonNullable<Parameters<Electron.Session['setPermissionRequestHandler']>[0]>;
const permissionHandlers = new WeakMap<Electron.Session, PermissionHandler>();
let permissionAnswer: boolean | null = null;
if (process.env.MIRA_PERMISSION_TEST === '1') app.on('session-created', target => {
  const setHandler = target.setPermissionRequestHandler.bind(target);
  target.setPermissionRequestHandler = handler => {
    if (handler) permissionHandlers.set(target, handler);
    return setHandler(handler);
  };
});
const downloadDirectory = process.env.MIRA_DOWNLOAD_TEST_DIR;
if (downloadDirectory) app.on('session-created', target => target.on('will-download', (_event, item) => {
  item.setSavePath(path.join(downloadDirectory, item.getFilename()));
}));
// Never open the real keychain or ask for a fingerprint.
safeStorage.encryptString = (text) => Buffer.from(`locked:${Buffer.from(text).toString('hex')}`);
safeStorage.decryptString = (data) => Buffer.from(data.toString().slice('locked:'.length), 'hex').toString();
if (process.platform === 'darwin') systemPreferences.canPromptTouchID = () => false;
let nativeMenu: Menu | null = null;
if (process.env.MIRA_NATIVE_MENU_TEST === '1') {
  const popup = Menu.prototype.popup;
  Menu.prototype.popup = function (options = {}) {
    // Record the actual OS menu so the isolated fixture can select its items.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    nativeMenu = this;
    return popup.call(this, { ...options, callback: () => { nativeMenu = null; options.callback?.(); } });
  };
}
process.on('uncaughtException', (error) => {
  fs.writeFileSync(path.join(directory, `${id}-failure.txt`), String(error.stack));
  app.exit(1);
});
app.on('before-quit', () =>
  reply(`${id}-quit.json`, { userData: app.getPath('userData'), argv: process.argv }),
);
const requestLock = app.requestSingleInstanceLock.bind(app);
let ownsLock = true;
app.requestSingleInstanceLock = (...args) => {
  const result = requestLock(...args);
  ownsLock = result;
  reply(`${id}-lock.json`, {
    result,
    userData: app.getPath('userData'),
    ready: app.isReady(),
    argv: process.argv,
  });
  return result;
};
const loadFile = BrowserWindow.prototype.loadFile;
BrowserWindow.prototype.loadURL = function (url) {
  return loadFile.call(this, renderer, { query: Object.fromEntries(new URL(url).searchParams) });
};
// Test fixture stays independent of the user's OS integrations.
app.setAsDefaultProtocolClient = () => false;
app.setUserTasks = () => false;
app.disableHardwareAcceleration();
let lastCommand = '';
let executing = false;
try {
  lastCommand = JSON.parse(fs.readFileSync(path.join(directory, `${id}-command.json`), 'utf8')).id;
} catch {
  /* First launch. */
}
async function run() {
  await import('../electron/main.ts');
  if (!ownsLock) return;
  await app.whenReady();
  reply(`${id}-ready.json`, { pid: process.pid });
  const poll = setInterval(async () => {
    if (executing) return;
    let command: {
      id: string;
      action: string;
      code?: string;
      index?: number;
      value?: string;
      payload?: unknown;
      file?: string;
      x?: number;
      y?: number;
      bounds?: { x: number; y: number; width: number; height: number };
      webContentsId?: number;
      input?: Electron.MouseInputEvent;
      preserveBounds?: boolean;
    };
    try {
      command = JSON.parse(fs.readFileSync(path.join(directory, `${id}-command.json`), 'utf8'));
    } catch {
      return;
    }
    if (command.id === lastCommand) return;
    lastCommand = command.id;
    executing = true;
    try {
      const windows = BrowserWindow.getAllWindows()
        .filter((win) => !win.isDestroyed())
        .sort((a, b) => a.id - b.id);
      const win = windows[command.index ?? 0];
      let result: unknown;
      if (command.action === 'virtual-authenticator') {
        const guest = webContents.fromId(command.webContentsId!);
        if (!guest || new URL(guest.getURL()).hostname !== 'localhost') throw new Error('Expected local test page');
        win.focus();
        guest.debugger.attach();
        await guest.debugger.sendCommand('WebAuthn.enable');
        await guest.debugger.sendCommand('WebAuthn.addVirtualAuthenticator', {
          options: { protocol: 'ctap2', transport: 'usb', hasResidentKey: true, hasUserVerification: true, isUserVerified: true },
        });
        result = true;
      }
      if (command.action === 'permission-request') {
        const guest = webContents.fromId(command.webContentsId!);
        const handler = guest && permissionHandlers.get(guest.session);
        if (!guest || !handler) throw new Error('Permission handler unavailable');
        permissionAnswer = null;
        handler(guest, command.value as Parameters<PermissionHandler>[1], answer => { permissionAnswer = answer; }, { requestingUrl: guest.getURL(), isMainFrame: true });
        result = true;
      }
      if (command.action === 'permission-answer') result = permissionAnswer;
      if (command.action === 'shortcut') {
        win.webContents.send('app-shortcut', command.value, command.payload);
        result = true;
      }
      if (command.action === 'open-external-url') {
        app.emit('second-instance', {}, ['mira', '.', command.value], '', null);
        result = true;
      }
      if (command.action === 'click') {
        // Unlike sendInputEvent, this is routed to the embedded page under the point.
        const { debugger: client } = win.webContents;
        if (!client.isAttached()) client.attach();
        for (const type of ['mousePressed', 'mouseReleased'])
          await client.sendCommand('Input.dispatchMouseEvent', { type, x: command.x, y: command.y, button: 'left', clickCount: 1 });
        result = true;
      }
      if (command.action === 'page-key') {
        const guest = webContents.fromId(command.webContentsId!)!;
        for (const type of ['keyDown', ...(command.value === 'Enter' ? ['char'] : []), 'keyUp'] as const)
          guest.sendInputEvent({ type: type as 'keyDown', keyCode: command.value!, modifiers: command.input?.modifiers });
        result = true;
      }
      if (command.action === 'page-type') {
        await webContents.fromId(command.webContentsId!)!.insertText(command.value!);
        result = true;
      }
      if (command.action === 'menu-snapshot') result = nativeMenu?.items.map(item => item.label) ?? [];
      if (command.action === 'menu-select') {
        const menu = nativeMenu;
        const item = menu?.items.find(item => item.label === command.value);
        if (!menu || !item || !item.enabled) throw new Error('Native menu item unavailable');
        item.click(item, win, {} as Electron.KeyboardEvent);
        menu.closePopup(win);
        result = true;
      }
      if (command.action === 'eval')
        result = await win.webContents.executeJavaScript(command.code!);
      if (command.action === 'mouse-input' && command.input) {
        win.webContents.sendInputEvent(command.input);
        result = true;
      }
      if (command.action === 'window-info')
        result = {
          processId: win.webContents.getOSProcessId(),
          bounds: win.getBounds(),
          content: win.getContentBounds(),
          parent: win.getParentWindow()?.id ?? null,
          onTop: win.isAlwaysOnTop(),
          visible: win.isVisible(),
          minimized: win.isMinimized(),
          focused: win.isFocused(),
        };
      if (command.action === 'window-bounds') {
        win.setBounds(command.bounds!);
        result = win.getBounds();
      }
      if (command.action === 'window-hide') {
        win.hide();
        result = true;
      }
      if (command.action === 'simulate-offline-updates') {
        const fetch = globalThis.fetch;
        globalThis.fetch = async (url, options) => {
          if (String(url).includes('api.github.com/repos/Mira-Studios/mira/releases')) {
            fs.writeFileSync(path.join(directory, 'update-check'), 'offline');
            throw new Error('Simulated offline update check');
          }
          return fetch(url, options);
        };
      }
      if (command.action === 'window-close') win.close();
      if (command.action === 'window-show') {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        result = true;
      }
      if (command.action === 'snapshot')
        result = {
          pid: process.pid,
          userData: app.getPath('userData'),
          sessionData: app.getPath('sessionData'),
          windows: windows.map((win) => win.id),
        };
      if (command.action === 'cookie-set') {
        await session.defaultSession.cookies.set({
          url: 'https://profiles.example',
          name: 'profile',
          value: command.value!,
          expirationDate: Date.now() / 1000 + 86400,
        });
        result = true;
      }
      if (command.action === 'cookie-get')
        result = await session.defaultSession.cookies.get({ name: 'profile' });
      if (command.action === 'picture') {
        dialog.showOpenDialog = (async () => ({
          canceled: false,
          filePaths: [command.file!],
        })) as typeof dialog.showOpenDialog;
        result = true;
      }
      if (command.action === 'screenshot') {
          if (!command.preserveBounds && (
          !new URL(win.webContents.getURL()).searchParams.has('profilePicker') &&
          !new URL(win.webContents.getURL()).searchParams.has('pip')
          )) {
          if (win.isMaximized()) win.unmaximize();
          win.setBounds({ x: 50, y: 50, width: 1200, height: 850 });
        }
        win.webContents.setBackgroundThrottling(false);
        win.show();
        win.focus();
        await delay(250);
        fs.writeFileSync(command.file!, (await win.webContents.capturePage()).toPNG());
        result = true;
      }
      reply(`${id}-${command.id}.json`, { ok: true, result: result ?? null });
      if (command.action === 'quit') app.quit();
    } catch (error) {
      reply(`${id}-${command.id}.json`, { ok: false, error: String(error) });
    } finally {
      executing = false;
    }
  }, 40);
  app.on('will-quit', () => clearInterval(poll));
}
void run().catch((error) => {
  fs.writeFileSync(path.join(directory, `${id}-failure.txt`), String(error.stack));
  app.exit(1);
});
