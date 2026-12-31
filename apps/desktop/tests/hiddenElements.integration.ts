// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

const server = http.createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Page</title><style>body { margin: 0 } div { height: 100px }</style>
    <div id="top" onclick="document.title = 'clicked'">Top</div><div class="banner x12345"><b style="display:block;height:50px">Ad</b></div><div>Plain</div><div>Last</div>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const site = new URL(url).host;
const mira = await startMira('hidden-elements');
const { until, evaluate, inPage } = mira;
const view = `[...document.querySelectorAll('webview')].find((item) => getComputedStyle(item).visibility === 'visible')`;
const rules = () => evaluate<string[]>(`JSON.parse(localStorage.getItem('mira.settings.browser.v1')).hiddenElements ?? []`);
const shown = () => inPage<string>(`[...document.querySelectorAll('body > div')].filter((item) => item.offsetHeight).map((item) => item.textContent).join()`);
const input = (event: object) => evaluate(`${view}.sendInputEvent(${JSON.stringify(event)}); true`);
/** Starts the picker from the page's right-click menu. */
async function startPicking() {
  await evaluate(`(() => { const view = ${view}; view.focus();
    for (const type of ['mouseDown', 'mouseUp']) view.sendInputEvent({ type, x: 200, y: 350, button: 'right', clickCount: 1 }); })(); true`);
  await until(() => evaluate<boolean>(`(() => { const item = [...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent.includes('Hide Element')); item?.click(); return !!item; })()`), 'The page menu can hide an element');
  await until(async () => await inPage<boolean>(`!!document.querySelector('html > [popover]')`) === true, 'The picker opens');
}
async function pick(y: number, keys: string[] = []) {
  await startPicking();
  // The first input after a page opens can get lost.
  for (let i = 0; i < 3; i++) { await input({ type: 'mouseMove', x: 20 + i, y }); await new Promise((resolve) => setTimeout(resolve, 100)); }
  await new Promise((resolve) => setTimeout(resolve, 150));
  for (const keyCode of keys) await input({ type: 'keyDown', keyCode });
  await new Promise((resolve) => setTimeout(resolve, 150));
  await input({ type: 'mouseDown', x: 20, y, button: 'left', clickCount: 1 });
  await input({ type: 'mouseUp', x: 20, y, button: 'left', clickCount: 1 });
}

try {
  await mira.saveSettings({ nativeTextFieldContextMenu: false });
  await mira.open(url);
  await pick(50);
  await until(async () => await shown() === 'Ad,Plain,Last', 'The element disappears');
  assert.deepEqual(await rules(), [`${site}###top`]);
  assert.equal(await inPage('document.title'), 'Page', 'The page does not get the click');

  await pick(20, ['Up']);
  await until(async () => await shown() === 'Plain,Last', 'The up arrow picks what is around it');
  assert.equal((await rules())[1], `${site}##div.banner`);
  await pick(150);
  await until(async () => await shown() === 'Plain', 'Elements without a name can be hidden');

  await startPicking();
  await input({ type: 'keyDown', keyCode: 'Escape' });
  await until(async () => await inPage<boolean>(`!document.querySelector('html > [popover]')`) === true, 'Escape cancels');
  assert.equal((await rules()).length, 3);

  await mira.restart();
  await mira.open(`${url}other`);
  await until(async () => await shown() === 'Plain', 'They stay hidden after a restart, on every page of the site');
  await mira.click('[title="Site settings"]');
  await until(() => evaluate<boolean>(`!!document.querySelector('#show-last-hidden')`), 'The site panel lists them');
  await mira.click('#show-last-hidden');
  await until(async () => await shown() === 'Plain,Last', 'The last one can be shown again');
  await mira.click('#show-hidden');
  await until(async () => await shown() === 'Top,Ad,Plain,Last', 'All can be shown again');
  console.log('PASS: page elements can be hidden');
} finally {
  await mira.quit();
  server.close();
}
