import { app, ipcMain, webContents, type WebContents } from 'electron';
import { darkPageHost, findLightSite, normalizeLightSites } from './darkPagesPolicy.ts';

type Policy = { enabled: boolean; lightSites: string[] };

/** Darkens websites with Chromium's own dark mode, so nothing is added to the pages. */
export function setupDarkPages() {
  const policies = new Map<number, Policy>();
  const darkened = new WeakSet<WebContents>();

  const darken = (page: WebContents) => {
    // Sites with a dark theme of their own use that one.
    for (const [command, values] of [
      ['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }],
      ['Emulation.setAutoDarkModeOverride', { enabled: true }],
    ] as const) void page.debugger.sendCommand(command, values).catch(() => undefined);
  };

  const update = (page: WebContents, url: string) => {
    const policy = page.hostWebContents ? policies.get(page.hostWebContents.id) : undefined;
    const dark = !!policy?.enabled && !!darkPageHost(url) && !findLightSite(url, policy.lightSites);
    if (dark === darkened.has(page)) return;
    try {
      if (!dark) {
        darkened.delete(page);
        page.debugger.detach();
        return;
      }
      if (!page.debugger.isAttached()) page.debugger.attach('1.3');
      darkened.add(page);
      page.debugger.once('detach', () => darkened.delete(page));
      darken(page);
    } catch {
      // The page is closing.
    }
  };

  app.on('web-contents-created', (_event, page) => {
    if (page.getType() !== 'webview') return;
    page.on('did-start-navigation', ({ url, isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) update(page, url);
    });
    // A new tab has no page yet when its first navigation starts, so what was sent then is lost.
    page.on('did-navigate', () => { if (darkened.has(page)) darken(page); });
  });

  ipcMain.handle('dark-pages-update', (event, enabled: unknown, lightSites: unknown) => {
    const host = event.sender;
    if (!policies.has(host.id)) host.once('destroyed', () => policies.delete(host.id));
    policies.set(host.id, { enabled: enabled === true, lightSites: normalizeLightSites(lightSites) });
    for (const page of webContents.getAllWebContents()) {
      if (page.hostWebContents?.id === host.id) update(page, page.getURL());
    }
  });
}
