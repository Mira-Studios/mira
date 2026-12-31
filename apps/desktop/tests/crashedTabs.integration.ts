// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

let visits = 0;
const server = http.createServer((request, response) => {
  if (request.url === '/') visits += 1;
  response.setHeader('content-type', 'text/html');
  response.end('<title>Page</title>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const mira = await startMira('crashed-tabs');
const { until, evaluate } = mira;
const crashPage = () => evaluate<boolean>(`document.body.innerText.includes('Tab Crashed')`);

try {
  await mira.open(url);
  assert.equal(await crashPage(), false);
  await evaluate(`document.querySelector('webview').loadURL('chrome://crash').catch(() => undefined); true`);
  await until(crashPage, 'A crashed website shows the crash page');

  const before = visits;
  await evaluate(`[...document.querySelectorAll('button')].find((item) => /reload/i.test(item.textContent)).click(); true`);
  await until(() => visits > before, 'Reload loads the website again');
  await until(async () => !(await crashPage()), 'The crash page goes away');
  console.log('PASS: crashed websites can be reloaded');
} finally {
  await mira.quit();
  server.close();
}
