import { app, BrowserWindow, clipboard, ipcMain, safeStorage, session, systemPreferences, webContents } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent, Session, WebContents, WebFrameMain } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { passwordOrigin, PasswordStore } from './passwordStore.ts';

/** A login that was just sent to a site. It is only offered for saving once it seems to have worked. */
interface Submission { origin: string; username: string; password: string; at: number; timer?: ReturnType<typeof setTimeout> }
interface SaveRequest { requestId: string; hostId: number; origin: string; password: string; payload: Record<string, unknown> }
const SUBMISSION_LIFETIME_MS = 60_000;
const SETTLE_MS = 1000;
const CLIPBOARD_LIFETIME_MS = 60_000;

/** Linux without a keyring would store passwords with a fixed key, which protects nothing. */
function canProtectPasswords(): boolean {
  if (process.platform !== 'linux') return true;
  return safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend() !== 'basic_text';
}

export function setupPasswords(options: {
  hostFor: (contents: WebContents) => BrowserWindow | null;
  isPrivate: (contents: WebContents) => boolean;
}): void {
  const store = new PasswordStore(app.getPath('userData'), {
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt: (text) => safeStorage.decryptString(Buffer.from(text, 'base64')),
  });
  const offers = new Map<number, { frame: WebFrameMain; origin: string; ids: string[] }>();
  const submissions = new Map<number, Submission>();
  const usernames = new Map<number, { origin: string; username: string; at: number }>();
  const requests = new Map<number, SaveRequest>();

  const register = (target: Session) => target.registerPreloadScript({
    type: 'frame', filePath: path.join(import.meta.dirname, 'passwordForms.cjs'),
  });
  register(session.defaultSession);
  app.on('session-created', (target) => { if (target !== session.defaultSession) register(target); });

  /** The site that owns a page's form. Never trust an address supplied by the page itself. */
  const formOrigin = (event: IpcMainEvent | IpcMainInvokeEvent): string | null => {
    const frame = event.senderFrame;
    if (event.sender.getType() !== 'webview' || !frame || frame.detached) return null;
    // A form inside another site's page can be disguised, so it gets nothing.
    for (let parent = frame.parent; parent; parent = parent.parent) if (parent.origin !== frame.origin) return null;
    return passwordOrigin(frame.origin);
  };
  const send = (contents: WebContents, channel: string, payload: unknown) => {
    const host = contents.isDestroyed() ? null : options.hostFor(contents);
    if (host && !host.isDestroyed() && !host.webContents.isDestroyed()) host.webContents.send(channel, payload);
    return host;
  };
  const closeSuggestions = (contents: WebContents) => {
    const offer = offers.get(contents.id);
    if (!offer) return;
    offers.delete(contents.id);
    if (!offer.frame.detached) offer.frame.send('password-suggest-closed');
    send(contents, 'password-suggestions', { webContentsId: contents.id, logins: [] });
  };
  const text = (value: unknown, length: number) => typeof value === 'string' ? value.slice(0, length) : '';

  // Suggestions are drawn by Mira on top of the page. The page only learns about a login once it is chosen.
  ipcMain.handle('password-suggest', async (event, raw: unknown) => {
    const data = raw && typeof raw === 'object' ? raw as { rect?: unknown; query?: unknown } : {};
    const rect = Array.isArray(data.rect) && data.rect.length === 3 && data.rect.every(Number.isFinite) ? data.rect as number[] : null;
    const origin = formOrigin(event);
    const frame = event.senderFrame;
    if (!origin || !frame || !rect) return 0;
    const query = text(data.query, 500).toLowerCase();
    const logins = (await store.list(origin).catch(() => []))
      .filter((login) => login.username.toLowerCase().startsWith(query)).slice(0, 8);
    if (event.sender.isDestroyed() || frame.detached) return 0;
    if (!logins.length) { closeSuggestions(event.sender); return 0; }
    offers.set(event.sender.id, { frame, origin, ids: logins.map((login) => login.id) });
    const zoom = event.sender.getZoomFactor();
    send(event.sender, 'password-suggestions', {
      webContentsId: event.sender.id, index: -1, rect: rect.map((value) => value * zoom),
      logins: logins.map(({ id, username }) => ({ id, username })),
    });
    return logins.length;
  });
  ipcMain.on('password-suggest-close', (event) => closeSuggestions(event.sender));
  ipcMain.on('password-suggest-index', (event, index: unknown) => {
    if (offers.has(event.sender.id) && Number.isInteger(index)) send(event.sender, 'password-suggestion-index', { webContentsId: event.sender.id, index });
  });

  const fill = async (contents: WebContents, id: unknown): Promise<boolean> => {
    const offer = offers.get(contents.id);
    if (!offer || typeof id !== 'string' || !offer.ids.includes(id)) return false;
    closeSuggestions(contents);
    const login = await store.reveal(id).catch(() => null);
    // The frame may have moved to another site while the password was being read.
    if (!login || contents.isDestroyed() || offer.frame.detached || offer.frame.origin !== offer.origin) return false;
    offer.frame.send('password-fill', login);
    if (!options.isPrivate(contents)) void store.markUsed(id).catch(() => undefined);
    return true;
  };
  ipcMain.on('password-suggest-accept', (event, index: unknown) => {
    const offer = offers.get(event.sender.id);
    if (offer && offer.frame === event.senderFrame && typeof index === 'number') void fill(event.sender, offer.ids[index]);
  });

  const settle = async (contents: WebContents) => {
    const submission = submissions.get(contents.id);
    submissions.delete(contents.id);
    if (!submission || Date.now() - submission.at > SUBMISSION_LIFETIME_MS) return;
    const { origin, password } = submission;
    const existing = await store.list(origin);
    // A form that only changes the password often leaves the username out.
    const username = submission.username || (existing.length === 1 ? existing[0].username : '');
    if (contents.isDestroyed()) return;
    const host = options.hostFor(contents);
    if (!host) return;
    const requestId = randomUUID();
    const payload = {
      requestId, webContentsId: contents.id, site: new URL(origin).host, username,
      known: existing.map((login) => login.username),
    };
    requests.set(contents.id, { requestId, hostId: host.id, origin, password, payload });
    send(contents, 'password-save-request', payload);
  };
  ipcMain.on('password-username', (event, value: unknown) => {
    const origin = formOrigin(event);
    const username = text(value, 500).trim();
    if (origin && username) usernames.set(event.sender.id, { origin, username, at: Date.now() });
  });
  ipcMain.on('password-submitted', async (event, raw: unknown) => {
    const data = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const contents = event.sender;
    const origin = formOrigin(event);
    const password = text(data.password, 5000);
    if (!origin || !password || options.isPrivate(contents) || !canProtectPasswords()) return;
    const earlier = usernames.get(contents.id);
    const username = text(data.username, 500).trim() ||
      (earlier?.origin === origin && Date.now() - earlier.at < 5 * SUBMISSION_LIFETIME_MS ? earlier.username : '');
    const submission: Submission = { origin, username, password, at: Date.now() };
    clearTimeout(submissions.get(contents.id)?.timer);
    submissions.set(contents.id, submission);
    try {
      const { enabled, never } = await store.settings();
      let wanted = enabled && !never.includes(origin);
      for (const login of wanted ? await store.list(origin) : []) {
        if ((!username || login.username === username) && (await store.reveal(login.id))?.password === password) wanted = false;
      }
      if (!wanted && submissions.get(contents.id) === submission) submissions.delete(contents.id);
    } catch { submissions.delete(contents.id); }
  });
  // The form is gone without a page load, which is how single-page sites sign in.
  ipcMain.on('password-form-gone', (event) => {
    if (submissions.get(event.sender.id)?.origin === formOrigin(event)) void settle(event.sender).catch(() => undefined);
  });

  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return;
    contents.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return;
      closeSuggestions(contents);
      clearTimeout(submissions.get(contents.id)?.timer);
    });
    // Sign-ins often pass through several pages. Wait until one of them stays.
    contents.on('dom-ready', () => {
      const submission = submissions.get(contents.id);
      if (!submission) return;
      clearTimeout(submission.timer);
      submission.timer = setTimeout(async () => {
        if (contents.isDestroyed() || submissions.get(contents.id) !== submission) return;
        // The same site asking for a password again means that this one was wrong.
        const again = passwordOrigin(contents.getURL()) === submission.origin && await contents.mainFrame.executeJavaScript(
          `[...document.querySelectorAll('input[type=password]')].some(field => field.checkVisibility())`,
        ).catch(() => false);
        if (again) submissions.delete(contents.id);
        else await settle(contents).catch(() => undefined);
      }, SETTLE_MS);
    });
    contents.once('destroyed', () => {
      clearTimeout(submissions.get(contents.id)?.timer);
      const request = requests.get(contents.id);
      const host = request && BrowserWindow.fromId(request.hostId);
      if (host && !host.isDestroyed() && !host.webContents.isDestroyed()) host.webContents.send('password-save-cancel', request.requestId);
      for (const map of [offers, submissions, usernames, requests]) map.delete(contents.id);
    });
  });

  /** Everything below is for Mira's own windows, never for pages. */
  const fromMira = (event: IpcMainInvokeEvent) =>
    event.sender.getType() === 'window' && event.senderFrame === event.sender.mainFrame;
  const handle = (channel: string, listener: (event: IpcMainInvokeEvent, value: unknown) => unknown) =>
    ipcMain.handle(channel, (event, value: unknown) => fromMira(event) ? listener(event, value) : null);
  const changed = () => {
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('passwords-changed');
    return true;
  };
  handle('password-suggest-pick', (event, raw) => {
    const data = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const contents = typeof data.webContentsId === 'number' ? webContents.fromId(data.webContentsId) : undefined;
    if (!contents || contents.isDestroyed() || options.hostFor(contents)?.webContents !== event.sender) return false;
    if (typeof data.id === 'string') return fill(contents, data.id);
    closeSuggestions(contents);
    return true;
  });
  handle('password-save-pending', (event) => [...requests.values()]
    .filter((request) => BrowserWindow.fromId(request.hostId)?.webContents === event.sender).map((request) => request.payload));
  handle('password-save-respond', async (event, raw) => {
    const data = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const entry = [...requests].find(([, request]) => request.requestId === data.requestId);
    if (!entry || BrowserWindow.fromId(entry[1].hostId)?.webContents !== event.sender) return false;
    const [contentsId, { origin, password }] = entry;
    // A failed save keeps the request, so it can be tried again.
    if (data.action === 'save') await store.save(origin, text(data.username, 500).trim(), password);
    else if (data.action === 'never') await store.setNever(origin, true);
    requests.delete(contentsId);
    return changed();
  });
  handle('passwords-list', async () => ({ ...await store.settings(), logins: await store.list(), available: canProtectPasswords() }));
  handle('passwords-set-enabled', async (_event, enabled) => { await store.setEnabled(enabled === true); return changed(); });
  handle('passwords-allow-site', async (_event, origin) => { await store.setNever(String(origin), false); return changed(); });
  handle('passwords-delete', async (_event, id) => { await store.delete(String(id)); return changed(); });
  handle('passwords-reveal', async (_event, raw) => {
    const data = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    if (process.platform === 'darwin' && systemPreferences.canPromptTouchID()) {
      try { await systemPreferences.promptTouchID('show a saved password'); } catch { return null; }
    }
    const password = (await store.reveal(String(data.id)))?.password ?? null;
    if (password === null || data.copy !== true) return password;
    clipboard.writeText(password);
    setTimeout(() => { if (clipboard.readText() === password) clipboard.clear(); }, CLIPBOARD_LIFETIME_MS).unref();
    return '';
  });
}
