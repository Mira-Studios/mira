// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

// The page answers normally until its script starts an endless loop.
const server = http.createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Stuck</title><script>addEventListener('load', () => setTimeout(() => { for (;;); }, 1000));</script>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const mira = await startMira('stuck-pages');
const { until, evaluate } = mira;
const tabs = () => evaluate<number>(`document.querySelectorAll('[data-tab-id]').length`);
const dialog = `[...document.querySelectorAll('.site-interaction')].find((item) => item.textContent.includes('responding') && !item.closest('[inert]'))`;
const asked = () => evaluate<boolean>(`!!${dialog}`);
const answer = (label: string) => evaluate(`[...${dialog}.querySelectorAll('button')].find((item) => item.textContent === ${JSON.stringify(label)}).click(); true`);
const closeTab = () => evaluate(`[...document.querySelectorAll('[aria-label="Close tab"]')].at(-1).click(); true`);
const openStuckPage = async () => { await mira.open(url); await delay(1500); };

try {
  // The first address replaces the empty tab, so the stuck page is never the only tab.
  await mira.open('mira://History');
  const before = await tabs();
  await openStuckPage();
  assert.equal(await tabs(), before + 1);

  await closeTab();
  await until(asked, 'Mira says that the page is not responding', 8000);
  await answer('Wait');
  await until(async () => !(await asked()), 'The dialog closes');
  assert.equal(await tabs(), before + 1, 'Waiting keeps the tab');
  await closeTab();
  await until(asked, 'Closing asks again', 8000);
  await answer('Close');
  await until(async () => (await tabs()) === before, 'The stuck tab closes', 5000);

  await delay(600); // Mira ignores the same address opened twice in quick succession.
  await openStuckPage();
  await mira.command('quit').catch(() => undefined);
  await until(asked, 'Quitting asks about the stuck page', 8000);
  await answer('Close');
  await until(() => !mira.running(), 'Mira quits', 8000);
  console.log('PASS: stuck pages can be closed');
} finally {
  await mira.quit();
  server.close();
}
