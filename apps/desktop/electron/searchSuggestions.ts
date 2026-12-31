import { BrowserWindow, ipcMain, net, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { parseSearchSuggestions, searchSuggestionUrl } from './searchSuggestionPolicy.ts';

const TIMEOUT_MS = 3000;
const MAX_RESPONSE_LENGTH = 64 * 1024;

export function setupSearchSuggestions(isPrivate: (contents: WebContents) => boolean): void {
  const requests = new WeakMap<WebContents, AbortController>();
  ipcMain.handle('search-suggestions', async (event: IpcMainInvokeEvent, engine: unknown, query: unknown) => {
    const { sender } = event;
    if (BrowserWindow.fromWebContents(sender)?.webContents !== sender || event.senderFrame !== sender.mainFrame) return [];
    requests.get(sender)?.abort(); // Only the latest text matters.
    const url = searchSuggestionUrl(engine, query);
    if (!url || isPrivate(sender)) return [];
    const request = new AbortController();
    requests.set(sender, request);
    try {
      // Without cookies, the engine cannot tie half-typed searches to an account.
      const response = await net.fetch(url, {
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
      const text = response.ok ? await response.text() : '';
      return text.length <= MAX_RESPONSE_LENGTH ? parseSearchSuggestions(text) : [];
    } catch { return []; }
  });
}
