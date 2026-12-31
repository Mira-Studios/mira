// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

let downloads = 0;
const server = createServer((request, response) => {
  if (request.url === '/cached.js') {
    downloads++;
    response.setHeader('Cache-Control', 'max-age=3600');
    response.setHeader('Content-Type', 'text/javascript');
    response.end('window.cached = true;');
    return;
  }
  response.setHeader('Content-Type', 'text/html');
  response.end(`<title>Site</title><script src="/cached.js"></script>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const site = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
const mira = await startMira('clear-data');
const { until, evaluate, inPage } = mira;
const store = `(async () => {
  document.cookie = 'visit=1; max-age=3600'; localStorage.visit = '1';
  await (await caches.open('visit')).put('/kept', new Response('1'));
  await new Promise((resolve, reject) => { const request = indexedDB.open('visit'); request.onsuccess = () => { request.result.close(); resolve(); }; request.onerror = reject; });
  return true;
})()`;
const stored = `(async () => [document.cookie, localStorage.visit, (await caches.keys()).length, (await indexedDB.databases()).length].map(String).join())()`;
const history = () => (mira.profileFile('history.json') as { url: string }[]).filter((entry) => entry.url === site).length;
const visit = async () => {
  await mira.open(site);
  await until(async () => await inPage<boolean>(store) === true, 'The site stores data');
  await until(() => history() > 0, 'The visit is recorded');
};
// Each visit to Settings opens another tab, so only look at the one on screen.
const shown = (selector: string) => `[...document.querySelectorAll('${selector}')].find((item) => item.checkVisibility({ visibilityProperty: true }))`;
const check = (row: string, id: string, wanted: boolean) => evaluate(`(() => {
  const box = ${shown(`${row} input[value="${id}"]`)}; if (box.checked !== ${wanted}) box.click(); return true;
})()`);
const clear = () => evaluate(`${shown('#clear-data-now button')}.click(); true`);
const openSettings = async () => {
  await mira.open('mira://Settings#section=privacy-security');
  await until(() => evaluate<boolean>(`!!${shown('#clear-data-on-exit')}`), 'The setting is shown');
};

try {
  await mira.saveSettings({ showBookmarksBar: true });
  await visit();
  assert.equal(downloads, 1);

  await openSettings();
  await evaluate(`localStorage.setItem('mira.test-own-data', 'kept'); true`);
  await clear();
  await until(() => evaluate<boolean>(`document.body.innerText.includes('Browsing data cleared.')`), 'Data is cleared');
  assert.equal(history(), 0);
  await mira.open(site);
  assert.equal(downloads, 2, 'Cached files are gone');
  assert.equal(await inPage(stored), 'visit=1,1,1,1', 'Site data stays unless chosen');

  await openSettings();
  await check('#clear-data-now', 'history', false);
  await check('#clear-data-now', 'cache', false);
  await check('#clear-data-now', 'sites', true);
  await clear();
  await until(() => evaluate<boolean>(`document.body.innerText.includes('signed out of most sites')`), 'Mira asks first');
  await evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent === 'Clear data').click(); true`);
  await until(() => evaluate<boolean>(`document.body.innerText.includes('Browsing data cleared.')`), 'Site data is cleared');
  assert.ok(history() > 0, 'History stays unless chosen');
  assert.equal(await evaluate(`localStorage.getItem('mira.test-own-data')`), 'kept', 'Mira keeps its own data');
  await mira.open(`${site}?after`);
  assert.equal(await inPage(stored), ',undefined,0,0');

  await visit();
  await openSettings();
  for (const id of ['history', 'sites', 'cache']) await check('#clear-data-on-exit', id, true);
  await until(() => { try { return mira.profileFile('clear-data.v1.json').onExit.length === 3; } catch { return false; } }, 'The choice is saved');
  await mira.quit();
  assert.deepEqual(mira.profileFile('history.json'), [], 'Quitting clears history');
  assert.deepEqual(mira.profileFile('recently-closed.json'), []);
  assert.equal(mira.profileFile('clear-data.v1.json').unfinished, false);

  // As if Mira had crashed with data left over.
  const profile = path.join(mira.data, 'Profiles/default');
  fs.writeFileSync(path.join(profile, 'clear-data.v1.json'), JSON.stringify({ onExit: ['history'], unfinished: true }));
  fs.writeFileSync(path.join(profile, 'history.json'), JSON.stringify([{ id: 'old', url: `${site}old`, title: 'Old', visitedAt: Date.now() }]));
  await mira.launch();
  assert.equal(await evaluate(`localStorage.getItem('mira.test-own-data')`), 'kept', 'Mira keeps its own data after quitting');
  assert.ok(!(mira.profileFile('history.json') as { id: string }[]).some((entry) => entry.id === 'old'), 'The next start finishes the job');
  await mira.open(`${site}?again`);
  assert.equal(await inPage(stored), ',undefined,0,0');
  console.log('PASS: clear browsing data');
} finally {
  await mira.quit();
  server.close();
}
