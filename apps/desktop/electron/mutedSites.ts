import { app, ipcMain, type WebContents } from 'electron';
import { isMutedSite, normalizeMutedSites } from './mutedSitesPolicy.ts';

const mutedByHost = new Map<number, string[]>();

/** Whether a tab's page is on a site its window has muted. */
export function isSiteMutedPage(page: WebContents): boolean {
  const host = page.hostWebContents;
  return !!host && isMutedSite(page.getURL(), mutedByHost.get(host.id) ?? []);
}

/** Silences a muted site as soon as its page starts, before it can play sound. Unmuting is left to the renderer, which knows the tab's own mute. */
export function setupMutedSites() {
  app.on('web-contents-created', (_event, page) => {
    if (page.getType() !== 'webview') return;
    page.on('did-start-navigation', ({ url, isMainFrame, isSameDocument }) => {
      if (!isMainFrame || isSameDocument) return;
      const host = page.hostWebContents;
      if (host && isMutedSite(url, mutedByHost.get(host.id) ?? [])) page.setAudioMuted(true);
    });
  });

  ipcMain.handle('muted-sites-update', (event, sites: unknown) => {
    const host = event.sender;
    if (!mutedByHost.has(host.id)) host.once('destroyed', () => mutedByHost.delete(host.id));
    mutedByHost.set(host.id, normalizeMutedSites(sites));
  });
}
