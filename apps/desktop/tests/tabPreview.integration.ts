// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

const server = http.createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  const red = request.url === '/red';
  response.end(`<title>${red ? 'Red page' : 'Blue page'}</title><body style="background:${red ? 'rgb(200,0,0)' : 'rgb(0,0,200)'}">`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const mira = await startMira('tab-preview');
const { until, evaluate } = mira;
const tabs = () => evaluate<string[]>(`[...document.querySelectorAll('[data-tab-id]')].map((tab) => tab.dataset.tabId)`);
const point = (id: string) => evaluate(`document.querySelector('[data-tab-id="${id}"] .tab-title').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); true`);
const card = (id: string) => evaluate<string | null>(`document.querySelector('[data-tab-preview="${id}"]')?.textContent ?? null`);
/** The middle color of the picture: red, green, blue. */
const picture = () => evaluate<number[] | null>(`(async () => {
  const image = document.querySelector('[data-tab-preview] img');
  if (!image) return null;
  await image.decode();
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
  context.drawImage(image, 0, 0, 1, 1);
  return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
})().catch(() => null)`);

try {
  await mira.open(`${url}red`);
  await mira.open(`${url}blue`);
  const [red, blue] = (await tabs()).slice(-2);
  await point(red);
  await until(async () => !!(await card(red))?.includes('Red page'), 'Pointing at a tab shows its title');
  assert.ok((await card(red))?.includes('/red'), 'The card shows the address');
  await until(async () => { const rgb = await picture(); return !!rgb && rgb[0] > 150 && rgb[2] < 60; }, 'The card shows a picture of a tab in the background');

  await point(blue);
  await until(async () => !!(await card(blue))?.includes('Blue page'), 'The card follows the pointer');
  assert.equal(await picture(), null, 'The tab already on screen needs no picture');
  assert.equal(await evaluate(`document.querySelectorAll('[data-tab-preview]').length`), 1);

  await evaluate(`document.querySelector('[data-tab-id="${blue}"]').parentElement.dispatchEvent(new PointerEvent('pointerleave')); true`);
  await until(async () => await card(blue) === null, 'The card goes away');

  await mira.saveSettings({ tabPreviews: false });
  await until(() => evaluate<boolean>(`document.querySelector('[data-tab-id="${red}"] .tab-title').title === 'Red page'`), 'Without previews the usual tooltip is back');
  await point(red);
  await new Promise((resolve) => setTimeout(resolve, 900));
  assert.equal(await card(red), null, 'Previews can be turned off');
  console.log('PASS: tabs show a preview');
} finally {
  await mira.quit();
  server.close();
}
