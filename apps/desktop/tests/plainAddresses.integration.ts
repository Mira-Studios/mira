// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

const server = http.createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Page ${request.url}</title>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
const mira = await startMira('plain-addresses');
const { until, evaluate } = mira;
type Bookmark = { title: string; url: string };
const bookmarks = () => evaluate<Bookmark[]>(`JSON.parse(localStorage.getItem('mira.bookmarks.v1') || '[]')`);
const save = (items: Bookmark[]) => evaluate(`localStorage.setItem('mira.bookmarks.v1', ${JSON.stringify(JSON.stringify(
  items.map((item) => ({ ...item, id: item.title, type: 'bookmark', createdAt: 1, updatedAt: 1 })),
))}); true`);
const row = (title: string) => `[...document.querySelectorAll('.drag-handle')].map((handle) => handle.parentElement).find((item) => item.querySelector('[title=${JSON.stringify(title)}]'))`;
const button = (scope: string, text: string) => `[...${scope}.querySelectorAll('button')].find((item) => item.textContent.trim() === ${JSON.stringify(text)})`;
const click = async (target: string) => {
  await until(async () => await evaluate(`!!(${target})`), `${target} exists`);
  await evaluate(`${target}.click(); true`);
};
const type = async (placeholder: string, value: string) => {
  const field = `document.querySelector('input[placeholder^=${JSON.stringify(placeholder)}]')`;
  await until(async () => await evaluate(`!!${field}`), `The ${placeholder} field is shown`);
  await evaluate(`(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(${field}, ${JSON.stringify(value)});
    ${field}.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
};
const shows = (path: string) => until(async () => await evaluate(`[...document.querySelectorAll('webview')].some((page) => new RegExp(${JSON.stringify(`^https?://${host}${path}$`)}).test(page.getAttribute('data-mira-tracked-src')))`), `${path} opens`);

try {
  await mira.open(`http://${host}/start`);
  // One saved by an earlier version.
  await save([{ title: 'old', url: `${host}/old` }]);
  await mira.restart();
  await mira.open('mira://Bookmarks');

  await click(button('document', 'Add Bookmark'));
  await type('Title', 'added');
  await type('URL', `${host}/added`);
  await click(button('document', 'Add'));
  await until(async () => (await bookmarks()).some((item) => item.title === 'added'), 'The bookmark is saved');
  assert.match((await bookmarks()).find((item) => item.title === 'added')!.url, new RegExp(`^https?://${host}/added$`));

  await click(row('old'));
  await shows('/old');

  await evaluate(`(() => {
    const settings = JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}');
    localStorage.setItem('mira.settings.browser.v1', JSON.stringify({ ...settings, newTabPage: ${JSON.stringify(`${host}/new-tab`)} }));
    return true;
  })()`);
  await mira.restart();
  await click(`document.querySelector('[title^="New Tab"], [aria-label^="New Tab"], [aria-label^="New tab"]')`);
  await shows('/new-tab');
  console.log('PASS: addresses without https:// open');
} finally {
  await mira.quit();
  server.close();
}
