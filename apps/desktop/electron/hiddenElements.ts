import { app, ipcMain, webContents, type WebContents } from 'electron';
import { pickElement } from './elementPicker.ts';
import { hiddenElementsCss, hiddenElementsSite, normalizeHiddenElements } from './hiddenElementsPolicy.ts';

const PICKER_WORLD = 1201;

/** Hides the parts of websites that the user pointed at. */
export function setupHiddenElements() {
  const rulesByWindow = new Map<number, string[]>();
  const applied = new WeakMap<WebContents, { css: string; key: Promise<string | null> }>();

  // Electron cannot remove styles again that were added with the user origin.
  const update = async (page: WebContents) => {
    const css = hiddenElementsCss(page.getURL(), rulesByWindow.get(page.hostWebContents?.id ?? -1) ?? []);
    const previous = applied.get(page);
    if ((previous?.css ?? '') === css) return;
    if (css) applied.set(page, { css, key: page.insertCSS(css).catch(() => null) });
    else applied.delete(page);
    const key = await previous?.key;
    if (key && !page.isDestroyed()) await page.removeInsertedCSS(key).catch(() => undefined);
  };

  app.on('web-contents-created', (_event, page) => {
    if (page.getType() !== 'webview') return;
    page.on('did-navigate', () => {
      applied.delete(page); // The styles went away with the old page.
      void update(page);
    });
  });

  ipcMain.handle('hidden-elements-update', (event, rules: unknown) => {
    const host = event.sender;
    if (!rulesByWindow.has(host.id)) host.once('destroyed', () => rulesByWindow.delete(host.id));
    rulesByWindow.set(host.id, normalizeHiddenElements(rules));
    for (const page of webContents.getAllWebContents()) if (page.hostWebContents?.id === host.id) void update(page);
  });

  /** Answers with the rule for the element the user clicks, or null. */
  ipcMain.handle('hidden-elements-pick', async (event, id: unknown) => {
    const page = typeof id === 'number' ? webContents.fromId(id) : undefined;
    if (!page || page.hostWebContents?.id !== event.sender.id) return null;
    const site = hiddenElementsSite(page.getURL());
    if (!site) return null;
    page.focus();
    const run = (code: string): Promise<unknown> => page.executeJavaScriptInIsolatedWorld(PICKER_WORLD, [{ code }]).catch(() => null);
    // Mira uses Escape to stop loading, so the page may never see it.
    const cancel = (_event: unknown, input: Electron.Input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') void run('window.miraStopPicking?.()');
    };
    page.on('before-input-event', cancel);
    const selector = await run(`(${pickElement.toString()})()`);
    if (!page.isDestroyed()) page.off('before-input-event', cancel);
    return typeof selector === 'string' ? normalizeHiddenElements([`${site}##${selector}`])[0] ?? null : null;
  });
}
