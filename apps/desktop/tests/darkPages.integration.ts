// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

const server = http.createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(request.url === '/own'
    ? '<meta name="color-scheme" content="light dark"><style>@media (prefers-color-scheme: dark) { body { background: rgb(16, 32, 200) } }</style><body>'
    : '<title>Page</title><body style="background: white">');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const mira = await startMira('dark-pages');
const { until, evaluate } = mira;
/** The color a visible page is really painted with: red, green, blue. */
const color = () => evaluate<number[] | null>(`(async () => {
  const view = [...document.querySelectorAll('webview')].find((item) => getComputedStyle(item).visibility === 'visible');
  const image = new Image();
  image.src = (await view.capturePage()).toDataURL();
  await image.decode();
  const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
  context.drawImage(image, 0, 0);
  return [...context.getImageData(image.width / 2, image.height / 2, 1, 1).data].slice(0, 3);
})().catch(() => null)`);
const shows = (check: (rgb: number[]) => boolean, message: string) => until(async () => { const rgb = await color(); return !!rgb && check(rgb); }, message);
const light = (rgb: number[]) => rgb.every((value) => value > 240);
const dark = (rgb: number[]) => rgb.every((value) => value < 60);

try {
  await mira.open(url);
  await shows(light, 'Pages are light by default');
  await mira.saveSettings({ darkPages: true });
  await shows(dark, 'An open page turns dark');

  await mira.open(`${url}own`);
  await shows(([red, , blue]) => red < 60 && blue > 150, 'A site with its own dark theme keeps its colors');

  await mira.open(`${url}again`);
  await shows(dark, 'New pages open dark');
  await mira.click('[title="Site settings"]');
  await until(async () => await evaluate(`!!document.querySelector('#dark-site')`), 'The site panel has a switch');
  await mira.click('#dark-site');
  await shows(light, 'The site can stay light');
  assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('mira.settings.browser.v1')).lightSites`), ['127.0.0.1']);

  await mira.restart();
  await mira.open(url);
  await shows(light, 'The site stays light after a restart');
  await mira.saveSettings({ lightSites: [] });
  await shows(dark, 'The site can be dark again');
  await mira.saveSettings({ darkPages: false });
  await shows(light, 'Turning it off restores the page');
  console.log('PASS: websites can be darkened');
} finally {
  await mira.quit();
  server.close();
}
