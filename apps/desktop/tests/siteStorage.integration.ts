// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>Store</title>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address() as { port: number };
const mira = await startMira('site-storage');
const { until, evaluate, invoke, inPage } = mira;
type SiteData = { origin: string; cookieCount: number; storageBytes: number };
const siteData = async () => (await invoke<{ sites: SiteData[] }>('site-data-list')).sites;
const stored = `(async () => {
  const databases = await indexedDB.databases();
  return [localStorage.length, document.cookie, (await caches.keys()).length, databases.length].join();
})()`;

try {
  for (const host of ['one.localhost', 'two.localhost']) {
    await mira.open(`http://${host}:${port}/store`);
    await inPage(`(async () => {
      localStorage.setItem('note', 'x'.repeat(5000));
      document.cookie = 'visit=1; max-age=9999';
      await (await caches.open('v1')).put('/cached', new Response('y'.repeat(20000)));
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('db', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('s').put('z'.repeat(30000), 1);
        open.onsuccess = () => { open.result.close(); resolve(); };
        open.onerror = reject;
      });
      return true;
    })()`);
    await until(async () => await inPage(stored) === '1,visit=1,1,1', `${host} stores data`);
  }
  const settingsBefore = await evaluate<number>(`localStorage.length`);
  assert.ok(settingsBefore > 0);
  await until(async () => (await siteData()).filter((site) => site.cookieCount === 1 && site.storageBytes > 50_000).length === 2,
    'Both sites are listed with their cookies and sizes');
  await invoke('site-data-delete', [{ origin: 'one.localhost' }]);
  await until(async () => (await siteData()).map((site) => site.origin).join() === 'two.localhost', 'Only the chosen site is cleared');
  assert.equal(await inPage(stored), '1,visit=1,1,1', 'The other site keeps its data');
  await mira.open('mira://Settings#section=privacy-security&subsection=cookies');
  await until(() => evaluate<boolean>(`[...document.querySelectorAll('.privacy-site-row')].some(row => /two\\.localhost.*1 cookie, \\d+ KB/.test(row.textContent))`),
    'Settings shows cookies and size');
  await invoke('site-data-delete-all');
  await until(async () => (await siteData()).length === 0, 'All sites can be cleared');
  assert.equal(await evaluate<number>(`localStorage.length`), settingsBefore, 'Mira keeps its own settings and bookmarks');
  await mira.open(`http://two.localhost:${port}/after`);
  assert.equal(await inPage(stored), '0,,0,0', 'Nothing is left');
  console.log('PASS: site data');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
