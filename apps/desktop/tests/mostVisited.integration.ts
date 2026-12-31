// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

const servers = await Promise.all([0, 1].map(() => new Promise<http.Server>((resolve) => {
  const server = http.createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<title>Page</title><body>');
  }).listen(0, '127.0.0.1', () => resolve(server));
})));
const [often, once] = servers.map((server) => `127.0.0.1:${(server.address() as AddressInfo).port}`);
const mira = await startMira('most-visited');
const { until, evaluate } = mira;
const row = () => evaluate<string[]>(`[...document.querySelectorAll('[data-top-site]')].map((item) => item.dataset.topSite)`);
const shows = (hosts: string[], message: string) => until(async () => (await row()).join() === hosts.join(), message);

try {
  await mira.open(`http://${often}/one`);
  await mira.open(`http://${often}/two`);
  await mira.open(`http://${once}/`);
  await mira.invoke('tab-open-url-in-new-tab', ['mira://newtab']);
  await until(() => evaluate<boolean>(`!!document.querySelector('[aria-label="Quick Navigate"]')`), 'The New Tab page opens');
  assert.deepEqual(await row(), [], 'Most visited sites are off by default');

  await mira.saveSettings({ showMostVisited: true });
  await shows([often, once], 'The sites are listed, most visited first');
  await mira.click(`[aria-label="Pin ${once}"]`);
  await shows([once, often], 'A pinned site comes first');
  await mira.click(`[aria-label="Remove ${often}"]`);
  await shows([once], 'A site can be removed');
  await mira.click(`[aria-label="Unpin ${once}"]`);
  await until(() => evaluate<boolean>(`!!document.querySelector('[aria-label="Pin ${once}"]')`), 'A site can be unpinned');

  await mira.click(`[data-top-site="${once}"] .quick-navigate-link`);
  await until(async () => await mira.inPage('location.href') === `http://${once}/`, 'A site opens');
  console.log('PASS: the New Tab page can list the most visited sites');
} finally {
  await mira.quit();
  for (const server of servers) server.close();
}
