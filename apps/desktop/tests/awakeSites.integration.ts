// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>Site</title>');
});
await new Promise<void>((resolve) => server.listen(0, resolve));
const { port } = server.address() as { port: number };
const mira = await startMira('awake-sites');
const { until, evaluate } = mira;
const sleeping = (host: string) => evaluate<boolean>(`(() => {
  const id = document.querySelector('webview[data-mira-tracked-src^="http://${host}:"]').dataset.miraTabId;
  return getComputedStyle(document.querySelector('[data-tab-id="' + id + '"]')).borderTopStyle === 'dashed';
})()`);
const marked = () => evaluate<boolean>(`!!document.querySelector('[data-mira-prevent-suspension="true"]')`);

try {
  await mira.open(`http://chat.localhost:${port}/`);
  await mira.open(`http://news.localhost:${port}/`);
  assert.equal(await marked(), false);
  await mira.open('mira://Settings');
  await until(() => evaluate<boolean>(`!!document.querySelector('#awake-site')`), 'Settings opens');
  await evaluate(`(() => {
    const input = document.querySelector('#awake-site');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'http://chat.localhost:${port}/room');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await until(() => evaluate<boolean>(`!document.querySelector('#awake-site ~ button').disabled`), 'The site can be added');
  await mira.click('#awake-site ~ button');
  await until(() => evaluate<boolean>(`!!document.querySelector('[data-awake-site="chat.localhost"]')`), 'The site is listed');
  assert.equal(await marked(), true, 'A minimized window with this site stays loaded');
  await mira.saveSettings({ tabSleepValue: 1, tabSleepUnit: 'seconds' });
  await until(() => sleeping('news.localhost'), 'Other tabs still sleep');
  await delay(1500);
  assert.equal(await sleeping('chat.localhost'), false, 'The chosen site stays awake');
  await mira.click('[data-awake-site] button');
  await until(() => sleeping('chat.localhost'), 'It sleeps again once removed');
  assert.equal(await marked(), false);
  console.log('PASS: sites that never sleep');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
