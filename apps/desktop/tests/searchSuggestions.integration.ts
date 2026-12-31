// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

// Stands in for the search engines, so the test never contacts them.
const asked: string[] = [];
const server = createServer((request, response) => {
  assert.equal(request.headers.cookie, undefined, 'No cookies are sent');
  const url = new URL(new URL(request.url!, 'http://x').searchParams.get('url')!);
  const query = url.searchParams.get('q')!;
  asked.push(`${url.hostname} ${query}`);
  response.setHeader('Set-Cookie', 'track=1');
  response.end(JSON.stringify([query, [query, `${query} food`, `${query} toys`]]));
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const stand = `http://127.0.0.1:${(server.address() as { port: number }).port}/?url=`;
const redirect = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mira-suggestions-')), 'redirect.cjs');
fs.writeFileSync(redirect, `setImmediate(() => {
  const { net } = require('electron'); const { fetch } = net;
  net.fetch = (url, options) => fetch.call(net, /suggest|duckduckgo/.test(url) ? ${JSON.stringify(stand)} + encodeURIComponent(url) : url, options);
});`);
const mira = await startMira('search-suggestions', { NODE_OPTIONS: `--require ${JSON.stringify(redirect)}` });
const { until, evaluate } = mira;
const type = (text: string, index = 0) => evaluate(`(() => {
  const field = document.querySelector('.address-input'); field.focus();
  field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(text)});
  field.dispatchEvent(new Event('input', { bubbles: true })); return true;
})()`, index);
const titles = (index = 0) => evaluate<string[]>(`[...document.querySelectorAll('.address-suggestion-title')].map((item) => item.textContent)`, index);

try {
  await mira.saveSettings({ searchEngine: 'google' });
  await type('cat');
  await until(async () => (await titles()).includes('Search cat'), 'The list opens');
  await delay(400);
  assert.deepEqual(asked, [], 'Nothing is sent by default');

  await mira.saveSettings({ searchSuggestions: true, searchEngineShortcutsEnabled: true });
  await type('cats');
  await until(async () => (await titles()).includes('cats food'), 'Suggestions are shown');
  assert.deepEqual(asked, ['suggestqueries.google.com cats']);
  assert.deepEqual((await titles()).slice(-3), ['Search cats', 'cats food', 'cats toys']);

  await type('example.com/private');
  await type('!d dogs');
  await until(async () => (await titles()).includes('dogs toys'), 'Another engine can be used for one search');
  assert.deepEqual(asked.slice(1), ['duckduckgo.com dogs'], 'Addresses are not sent');
  await evaluate(`[...document.querySelectorAll('.address-suggestion')].find((item) => item.textContent === 'dogs toys').click(); true`);
  await until(() => evaluate<boolean>(`document.querySelector('.address-input').value.includes('duckduckgo.com/?q=dogs')`), 'The suggestion opens in that engine');

  const count = asked.length;
  await mira.invoke('window-new-private');
  await mira.windowReady(1);
  await type('secret plans', 1);
  await until(async () => (await titles(1)).includes('Search secret plans'), 'The private list opens');
  await delay(400);
  assert.equal(asked.length, count, 'Private windows send nothing');
  console.log('PASS: search suggestions');
} finally {
  await mira.quit();
  server.close();
  fs.rmSync(path.dirname(redirect), { recursive: true });
}
