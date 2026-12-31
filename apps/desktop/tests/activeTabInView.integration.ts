// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { startMira } from './miraApp.ts';

const mira = await startMira('tab-strip');
const inView = (id: string) => mira.evaluate<boolean>(`(() => {
  const tab = document.querySelector('[data-tab-id="${id}"]').getBoundingClientRect();
  return tab.width > 20 && tab.left >= 0 && tab.right <= innerWidth && !!document.querySelector('[data-tab-id="${id}"].theme-tab-selected');
})()`);

try {
  const firstTab = await mira.evaluate<string>(`document.querySelector('[data-tab-id]').dataset.tabId`);
  for (let i = 0; i < 25; i++) await mira.click('.tab-new-tab-btn');
  await mira.until(async () => await inView(await mira.evaluate<string>(`document.querySelector('.theme-tab-selected').dataset.tabId`)), 'A new tab scrolls into view');
  assert.equal(await inView(firstTab), false, 'The strip overflows');
  await mira.command('shortcut', { value: 'activate-tab-index', payload: 1 });
  await mira.until(() => inView(firstTab), 'Switching with the keyboard scrolls to the tab');
  console.log('PASS: the active tab stays in view');
} finally {
  await mira.quit();
}
