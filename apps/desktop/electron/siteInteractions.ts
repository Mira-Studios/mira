import { app, BrowserWindow, ipcMain, webContents, type WebContents } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { phoneRequest, runPhone, type PhoneRequest, type PhoneCredential } from './phonePasskey.ts';
import { randomUUID } from 'node:crypto';
import { confirmEditorWindowClose } from './fileEditors.ts';
import { signInRequest } from './siteSignInPolicy.ts';

type Kind = 'alert' | 'confirm' | 'prompt' | 'beforeunload' | 'passkey' | 'sign-in';
type Answer = { accepted: boolean; value?: string; password?: string; credential?: PhoneCredential };
const phoneBinary = process.platform !== 'darwin' ? '' : app.isPackaged
  ? join(process.resourcesPath, 'mira-phone-passkey')
  : join(import.meta.dirname, '../native/phone-passkey/target/debug/mira-phone-passkey');
type Pending = {
  source: WebContents; hostId: number; kind: Kind; clientId?: string;
  payload: Record<string, unknown>;
  phone?: PhoneRequest;
  stop?: () => void;
  reply: (answer: Answer) => void;
};
const pending = new Map<string, Pending>();
const unloadDecisions = new Map<number, 'allow' | 'stay'>();
const allowedWindows = new Set<number>();
/** Pages asked to close by the user, whose questions must not stay hidden in a background tab. */
const closingPages = new Set<WebContents>();
const closingWindows = new Map<number, Promise<boolean>>();
export function hasPendingWindowInteraction(hostId: number): boolean {
  return closingWindows.has(hostId) || [...pending.values()].some(request => request.hostId === hostId);
}
let resolveWindow: (contents: WebContents) => BrowserWindow | null;
let beforeWindowClose: ((win: BrowserWindow) => Promise<void>) | undefined;

function hostFor(contents: WebContents): BrowserWindow | null {
  let host = resolveWindow?.(contents) ?? BrowserWindow.fromWebContents(contents);
  while (host?.getParentWindow()) host = host.getParentWindow();
  return host;
}

function finish(id: string, answer: Answer): void {
  const request = pending.get(id);
  if (!request) return;
  pending.delete(id);
  request.stop?.();
  try { request.reply(answer); } catch { /* The requesting frame may have navigated. */ }
  const host = BrowserWindow.fromId(request.hostId);
  if (host && !host.isDestroyed() && !host.webContents.isDestroyed()) host.webContents.send('site-interaction-cancel', id);
}

function cancelFor(contents: WebContents, sameDocument = false): void {
  for (const [id, request] of pending) {
    if (request.source !== contents) continue;
    // Sign-in flows can update history while the same document awaits WebAuthn.
    if (sameDocument && request.kind === 'passkey') continue;
    finish(id, { accepted: false });
  }
}

function ask(source: WebContents, kind: Kind, data: Record<string, unknown>, reply: Pending['reply'], phone?: PhoneRequest): void {
  const host = hostFor(source);
  if (!host || host.isDestroyed() || host.webContents.isDestroyed()) { reply({ accepted: false }); return; }
  if (kind === 'passkey') {
    for (const [id, request] of pending) {
      if (request.source === source && request.kind === 'passkey') finish(id, { accepted: false });
    }
  }
  const requestId = randomUUID();
  const clientId = typeof data.clientId === 'string' ? data.clientId.slice(0, 100) : undefined;
  let site = 'This page';
  try { site = new URL(typeof data.url === 'string' ? data.url : source.getURL()).hostname || site; } catch { /* Local page. */ }
  const bringForward = kind === 'beforeunload' ? closingPages.has(source) : data.app === true && typeof data.tabId === 'string';
  if (bringForward) {
    if (host.isMinimized()) host.restore();
    host.show();
  }
  const payload = {
    bringForward, requestId, kind, webContentsId: source.id, site, phoneAvailable: !!phone,
    message: typeof data.message === 'string' ? data.message.slice(0, 4000) : '',
    defaultValue: typeof data.defaultValue === 'string' ? data.defaultValue.slice(0, 4000) : '',
    intent: data.intent === 'create' ? 'create' : 'get',
    unresponsive: data.unresponsive === true,
    app: data.app === true,
    title: data.app === true && typeof data.title === 'string' ? data.title.slice(0, 200) : undefined,
    confirmLabel: data.app === true && typeof data.confirmLabel === 'string' ? data.confirmLabel.slice(0, 60) : undefined,
    cancelLabel: data.app === true && typeof data.cancelLabel === 'string' ? data.cancelLabel.slice(0, 60) : undefined,
    secondaryLabel: data.app === true && typeof data.secondaryLabel === 'string' ? data.secondaryLabel.slice(0, 60) : undefined,
    tabId: data.app === true && typeof data.tabId === 'string' ? data.tabId : undefined,
  };
  pending.set(requestId, { source, hostId: host.id, kind, reply, clientId, payload, phone });
  host.webContents.send('site-interaction-request', payload);
}

export function requestAppDialog(win: BrowserWindow, options: {
  kind?: 'alert' | 'confirm' | 'prompt'; title: string; message?: string;
  confirmLabel?: string; cancelLabel?: string; secondaryLabel?: string; defaultValue?: string;
  tabId?: string;
}): Promise<Answer> {
  if (win.isDestroyed() || win.webContents.isDestroyed()) return Promise.resolve({ accepted: false });
  return new Promise((resolve) => ask(win.webContents, options.kind ?? 'confirm', { ...options, app: true }, resolve));
}

export function consumeUnloadDecision(contents: WebContents): 'allow' | 'stay' | undefined {
  const decision = unloadDecisions.get(contents.id);
  unloadDecisions.delete(contents.id);
  return decision;
}

export function requestUnloadDialog(contents: WebContents, unresponsive = false): Promise<boolean> {
  return new Promise((resolve) => ask(contents, 'beforeunload', { unresponsive }, (answer) => resolve(answer.accepted)));
}

const PAGE_ANSWER_TIMEOUT_MS = 3000;
const NO_ANSWER = Symbol('no answer');
const unresponsive = new WeakSet<WebContents>();
/** Waits for a page to answer, but not forever: a page stuck in a script never does. */
async function answerFrom<T>(contents: WebContents, answer: Promise<T>): Promise<T | typeof NO_ANSWER> {
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    return await Promise.race([answer, new Promise<typeof NO_ANSWER>((resolve) => {
      timer = setInterval(() => {
        // Scripts also pause while the page shows a dialog, which is up to the user.
        if (![...pending.values()].some((request) => request.source === contents)) resolve(NO_ANSWER);
      }, PAGE_ANSWER_TIMEOUT_MS);
    })]);
  } finally { clearInterval(timer); }
}

const closeChecks = new Map<WebContents, Promise<boolean>>();
/** Asks a page whether it can close. Repeated requests share one check and its dialog. */
export function confirmContentsClose(contents: WebContents): Promise<boolean> {
  const current = closeChecks.get(contents);
  if (current) return current;
  const check = checkContentsClose(contents).finally(() => closeChecks.delete(contents));
  closeChecks.set(contents, check);
  return check;
}

async function checkContentsClose(contents: WebContents): Promise<boolean> {
  if (contents.isDestroyed()) return true;
  unresponsive.delete(contents);
  try {
    for (const frame of contents.mainFrame.framesInSubtree) {
      // Chromium can keep an inactive frame in the tree without a live document.
      if (frame.detached || !frame.url) continue;
      let result: unknown;
      try {
        result = await answerFrom(contents, frame.executeJavaScript(`(() => {
      if (window.__miraSiteInteractions) return window.__miraSiteInteractions.checkBeforeUnload();
      const event = new Event('beforeunload', {cancelable:true});
      let returnValue = '';
      Object.defineProperty(event, 'returnValue', {get:()=>returnValue, set:value=>{returnValue=String(value ?? '');}});
      const handler = window.onbeforeunload;
      window.onbeforeunload = null;
      try {
        window.dispatchEvent(event);
        const value = handler?.call(window, event);
        return returnValue || event.defaultPrevented || (value !== undefined && value !== null) ? 'ask' : true;
      } finally { window.onbeforeunload = handler; }
    })()`));
      } catch (error) {
        if (contents.isDestroyed()) return true;
        // Script-disabled frames cannot run beforeunload handlers. Frames may
        // also disappear while a page is adding/removing embedded content.
        if (frame.detached || error === 'Script not run' || (error instanceof Error && error.message === 'Script not run')) continue;
        return requestUnloadDialog(contents);
      }
      if (result === NO_ANSWER) {
        unresponsive.add(contents);
        return requestUnloadDialog(contents, true);
      }
      if (result === 'ask') {
        const accepted = await new Promise<boolean>((resolve) => ask(contents, 'beforeunload', { url: frame.url }, (answer) => resolve(answer.accepted)));
        if (!accepted) return false;
      } else if (result === false) return false;
    }
    return true;
  } catch {
    if (contents.isDestroyed() || !contents.getURL() || contents.isCrashed()) return true;
    // An unreadable frame must not silently make the tab impossible to close.
    return requestUnloadDialog(contents);
  }
}

/** Lets a page close without asking again. Returns false if it is not responding. */
export async function allowContentsClose(contents: WebContents): Promise<boolean> {
  if (contents.isDestroyed()) return true;
  unloadDecisions.set(contents.id, 'allow');
  if (unresponsive.has(contents)) return false;
  for (const frame of contents.mainFrame.framesInSubtree) {
    if (frame.detached || !frame.url) continue;
    const allowed = frame.executeJavaScript('window.__miraSiteInteractions?.allowNextUnload()').catch(() => undefined);
    if (await answerFrom(contents, allowed) === NO_ANSWER) return false;
  }
  return true;
}

/** Checks whether a page can close, showing its tab if it has a question for the user. */
export async function confirmUserClose(contents: WebContents): Promise<boolean> {
  closingPages.add(contents);
  try { return await confirmContentsClose(contents); } finally { closingPages.delete(contents); }
}

function windowGuests(win: BrowserWindow): WebContents[] {
  return webContents.getAllWebContents().filter((contents) =>
    contents !== win.webContents && !contents.isDestroyed() && hostFor(contents)?.id === win.id);
}

export async function allowWindowClose(win: BrowserWindow): Promise<void> {
  for (const contents of windowGuests(win)) await allowContentsClose(contents);
}

export async function confirmWindowClose(win: BrowserWindow, commit = true): Promise<boolean> {
  if (!await confirmEditorWindowClose(win)) return false;
  const guests = windowGuests(win);
  for (const contents of guests) {
    if (!await confirmUserClose(contents)) return false;
    if (win.isDestroyed()) return true;
  }
  if (commit) for (const contents of guests) await allowContentsClose(contents);
  return true;
}

export function canCloseWindow(win: BrowserWindow): boolean { return allowedWindows.has(win.id); }
export function markWindowCloseAllowed(win: BrowserWindow): void { allowedWindows.add(win.id); }

export function requestWindowClose(win: BrowserWindow): Promise<boolean> {
  const current = closingWindows.get(win.id);
  if (current) return current;
  const closing = (async () => {
    if (!await confirmWindowClose(win, false)) return false;
    await beforeWindowClose?.(win);
    if (win.isDestroyed()) return true;
    await allowWindowClose(win);
    if (!win.isDestroyed()) { allowedWindows.add(win.id); win.close(); }
    return true;
  })().finally(() => closingWindows.delete(win.id));
  closingWindows.set(win.id, closing);
  return closing;
}

export function setupSiteInteractions(getWindow: typeof resolveWindow, onBeforeWindowClose?: typeof beforeWindowClose): void {
  resolveWindow = getWindow;
  beforeWindowClose = onBeforeWindowClose;
  ipcMain.handle('app-dialog-request', (event, raw: unknown) => {
    const win = hostFor(event.sender);
    if (!win || win.webContents !== event.sender || !raw || typeof raw !== 'object') return { accepted: false };
    const data = raw as Record<string, unknown>;
    if (!['alert', 'confirm', 'prompt'].includes(String(data.kind)) || typeof data.title !== 'string') return { accepted: false };
    return requestAppDialog(win, {
      kind: data.kind as 'alert' | 'confirm' | 'prompt', title: data.title,
      message: typeof data.message === 'string' ? data.message : undefined,
      confirmLabel: typeof data.confirmLabel === 'string' ? data.confirmLabel : undefined,
      cancelLabel: typeof data.cancelLabel === 'string' ? data.cancelLabel : undefined,
      defaultValue: typeof data.defaultValue === 'string' ? data.defaultValue : undefined,
    });
  });
  ipcMain.handle('site-interactions-ready', (event) => {
    const hostId = BrowserWindow.fromWebContents(event.sender)?.id;
    for (const request of pending.values()) {
      if (request.hostId === hostId) event.sender.send('site-interaction-request', request.payload);
    }
  });
  ipcMain.on('webview-site-dialog-sync', (event, raw: unknown) => {
    const data = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const kind = data.type as Kind;
    if (!['alert', 'confirm', 'prompt', 'beforeunload'].includes(kind)) { event.returnValue = null; return; }
    ask(event.sender, kind, { ...data, app: false, url: event.senderFrame?.url }, (answer) => {
      if (kind === 'beforeunload' && data.trusted === true && !answer.accepted) unloadDecisions.set(event.sender.id, 'stay');
      event.returnValue = kind === 'prompt' ? (answer.accepted ? answer.value ?? '' : null) : answer.accepted;
    });
  });
  ipcMain.handle('webview-passkey-request', (event, raw: unknown) => {
    const data = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    if (typeof data.clientId !== 'string') return false;
    const frame = event.senderFrame;
    if (!frame || frame.detached || event.sender.getType() !== 'webview') return false;
    let phone: PhoneRequest | undefined;
    let message = '';
    if (phoneBinary) {
      message = 'Connect your security key to continue.';
      if (data.phone && typeof data.phone === 'object' && existsSync(phoneBinary)) {
        // Use the browser's frame origins, never a domain supplied by the page.
        let sameOrigin = true;
        for (let parent = frame.parent; parent; parent = parent.parent) {
          if (parent.origin !== frame.origin) sameOrigin = false;
        }
        if (!sameOrigin) {
          message = 'Open the sign-in page in its own tab to use your phone.';
        } else {
          try {
            phone = phoneRequest(frame.origin, data.intent, data.phone as Record<string, unknown>);
            message = data.intent === 'create'
              ? 'Save this passkey on your phone or a security key.'
              : 'Use your phone or a security key to sign in.';
          } catch {
            // Chromium handles requests the phone transport cannot validate.
          }
        }
      }
    }
    return new Promise<boolean | PhoneCredential>((resolve) => ask(event.sender, 'passkey', {
      clientId: data.clientId, intent: data.intent, url: frame.url, message,
    }, (answer) => resolve(answer.credential ?? answer.accepted), phone));
  });
  ipcMain.on('webview-passkey-cancel', (event, clientId: unknown) => {
    for (const [id, request] of pending) {
      if (request.source === event.sender && request.kind === 'passkey' && request.clientId === clientId) finish(id, { accepted: false });
    }
  });
  ipcMain.handle('site-interaction-respond', (event, raw: unknown) => {
    const data = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const id = typeof data.requestId === 'string' ? data.requestId : '';
    const request = pending.get(id);
    if (!request || BrowserWindow.fromWebContents(event.sender)?.id !== request.hostId) return false;
    if (request.phone && data.accepted === true && data.value === 'phone') {
      if (request.stop || request.source.isDestroyed()) return false;
      const update = (message: string, qr?: string) => {
        if (!pending.has(id) || event.sender.isDestroyed()) return;
        Object.assign(request.payload, {message, qr, connecting: !!request.stop});
        event.sender.send('site-interaction-request', request.payload);
      };
      request.stop = runPhone(phoneBinary, request.phone, qr => {
        if (qr) update('Turn on Bluetooth on both devices, then scan this code with your phone’s camera.', qr);
        else update('Follow the instructions on your phone.');
      }, credential => {
        if (credential) finish(id, {accepted:true, credential});
        else {
          request.stop = undefined;
          update('Couldn’t connect to your phone. Check Bluetooth and try again.');
        }
      });
      update('Preparing QR code…');
      return true;
    }
    finish(id, {
      accepted: data.accepted === true,
      value: typeof data.value === 'string' ? data.value : undefined,
      password: request.kind === 'sign-in' && typeof data.password === 'string' ? data.password : undefined,
    });
    return true;
  });
  // A page that is still opening is not in getURL() yet.
  const opening = new WeakMap<WebContents, string>();
  app.on('login', (event, contents, details, auth, callback) => {
    event.preventDefault();
    // Mira's own window loads site icons, which must never ask for a password.
    const host = contents && !contents.isDestroyed() ? hostFor(contents) : null;
    const request = host && host.webContents !== contents
      ? signInRequest(details, auth, [contents.getURL(), opening.get(contents)]) : null;
    if (!request) { callback(); return; }
    ask(contents, 'sign-in', request, (answer) => {
      if (answer.accepted) callback(answer.value ?? '', answer.password ?? '');
      else callback();
    });
  });
  app.on('web-contents-created', (_event, contents) => {
    contents.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) { opening.set(contents, url); cancelFor(contents); unloadDecisions.delete(contents.id); }
    });
    contents.on('did-redirect-navigation', (_event, url, _isInPlace, isMainFrame) => { if (isMainFrame) opening.set(contents, url); });
    contents.on('did-stop-loading', () => opening.delete(contents));
    contents.on('did-navigate-in-page', (_event, _url, isMainFrame) => { if (isMainFrame) cancelFor(contents, true); });
    contents.once('destroyed', () => { cancelFor(contents); unloadDecisions.delete(contents.id); });
    contents.on('render-process-gone', () => cancelFor(contents));
  });
  app.on('browser-window-created', (_event, win) => win.once('closed', () => {
    allowedWindows.delete(win.id);
    for (const [id, request] of pending) if (request.hostId === win.id) finish(id, { accepted: false });
  }));
}
