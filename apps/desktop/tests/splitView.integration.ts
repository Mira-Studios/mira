// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

const server = createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Page ${request.url}</title><h1>Ready</h1>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const mira = await startMira('split-view', { MIRA_NATIVE_MENU_TEST: '1', MIRA_TEST_PAGE_FOCUS: '1' });
const { until, evaluate, command } = mira;
const tabFor = async (page: string) => (await evaluate<string | null>(
  `document.querySelector('webview[data-mira-tracked-src$="${page}"]')?.dataset.miraTabId ?? null`))!;
const selectTab = (id: string) => mira.click(`[data-tab-id="${id}"]`);
const tabMenu = async (tabId: string, label: string) => {
  await evaluate(`document.querySelector('[data-tab-id="${tabId}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 })); true`);
  await until(async () => (await command<string[]>('menu-snapshot')).includes(label), `The tab menu offers ${label}`);
  await command('menu-select', { value: label });
};
/** Pages on screen as [address, left edge, right edge], from left to right. */
const onScreen = () => evaluate<[string, number, number][]>(`[...document.querySelectorAll('webview')]
  .filter(view => getComputedStyle(view).visibility === 'visible')
  .map(view => { const box = view.getBoundingClientRect(); return [new URL(view.getURL()).pathname, Math.round(box.left), Math.round(box.right)]; })
  .sort((a, b) => a[1] - b[1])`);
const pages = async () => (await onScreen()).map((page) => page[0]).join();
const selected = () => evaluate<string>(`document.querySelector('.theme-tab-selected').dataset.tabId`);
const sleeping = (id: string) => evaluate<boolean>(`getComputedStyle(document.querySelector('[data-tab-id="${id}"]')).borderTopStyle === 'dashed'`);

try {
  for (const page of ['/other', '/left', '/right']) await mira.open(url + page);
  const [other, left, right] = [await tabFor('/other'), await tabFor('/left'), await tabFor('/right')];
  await tabMenu(left, 'Split with Current Tab');
  await until(async () => await pages() === '/left,/right', 'Both pages are shown');
  const before = await onScreen();
  assert.ok(before[0][2] <= before[1][1] && before[0][2] - before[0][1] > 200, `The pages do not overlap: ${JSON.stringify(before)}`);
  assert.equal(await selected(), right);
  // Click for real: pages swallow the click, so only the focus change is visible to Mira.
  await command('click', { x: before[1][1] + 60, y: 400 });
  await command('click', { x: before[0][1] + 60, y: 400 });
  await until(async () => await selected() === left, 'Using the other half selects its tab');
  await evaluate(`document.querySelector('.split-divider').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); true`);
  await until(async () => (await onScreen())[0][2] > before[0][2] + 20, 'The divider resizes both halves');
  const fullscreen = (type: string) => evaluate(`document.querySelector('webview[data-mira-tab-id="${left}"]').dispatchEvent(new Event('${type}-html-full-screen')); true`);
  await fullscreen('enter');
  await until(async () => await pages() === '/left', 'A fullscreen page gets the whole window');
  await fullscreen('leave');
  await until(async () => await pages() === '/left,/right', 'Leaving fullscreen brings the split back');

  await mira.saveSettings({ tabSleepValue: 1, tabSleepUnit: 'seconds' });
  await until(() => sleeping(other), 'Background tabs still sleep');
  await delay(1500);
  assert.deepEqual([await sleeping(left), await sleeping(right)], [false, false], 'Both halves stay awake');
  await mira.saveSettings({ tabSleepValue: 3, tabSleepUnit: 'minutes' });

  await selectTab(other);
  await until(async () => await pages() === '/other', 'Another tab hides the split');
  await selectTab(right);
  await until(async () => await pages() === '/left,/right', 'Returning to either tab shows both');
  const savedSplits = () => (mira.profileFile('session.json') as { windows: { tabs: { id: string; splitId?: string }[] }[] })
    .windows.flatMap((window) => window.tabs).filter((tab) => tab.splitId).map((tab) => tab.id).sort().join();
  await until(() => savedSplits() === [left, right].sort().join(), 'The split is saved with the session');
  await mira.click(`[data-tab-id="${right}"] [aria-label="Close tab"]`);
  await until(async () => await pages() === '/left' && await selected() === left, 'Closing one half keeps the other');
  await tabMenu(left, 'Split with New Tab');
  await until(() => evaluate<boolean>(`!!document.querySelector('[data-split-pane] .internal-page-scroll')`), 'A tab can be split with a new tab');
  await tabMenu(left, 'Close Split View');
  await until(() => evaluate<boolean>(`!document.querySelector('[data-split-pane]')`), 'The split can be closed');
  console.log('PASS: split view');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
