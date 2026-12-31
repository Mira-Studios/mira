// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

const server = http.createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>Page</title>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const mira = await startMira('media-menu');
const { until, evaluate } = mira;
const items = () => evaluate<string[]>(`[...document.querySelectorAll('.mira-context-menu-item')].map((item) => item.querySelector('.mira-context-menu-item-label').textContent + (item.disabled ? ' (off)' : ''))`);
const menuFor = async (mediaType: string, srcURL: string) => {
  await evaluate(`(() => {
    const event = new Event('context-menu', { cancelable: true });
    event.params = { x: 5, y: 5, mediaType: ${JSON.stringify(mediaType)}, srcURL: ${JSON.stringify(srcURL)}, pageURL: ${JSON.stringify(url)} };
    document.querySelector('webview').dispatchEvent(event);
    return true;
  })()`);
  await until(async () => (await items()).length > 0, 'The menu opens');
  const labels = await items();
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
  await until(async () => (await items()).length === 0, 'The menu closes');
  return labels;
};

try {
  await mira.saveSettings({ nativeTextFieldContextMenu: false });
  await mira.open(url);
  assert.deepEqual(await menuFor('image', 'photo.png'),
    ['Open Image in New Tab', 'Save Image As', 'Copy Image', 'Copy Image Address', 'Inspect']);
  assert.deepEqual(await menuFor('video', 'clip.mp4'),
    ['Open Video in New Tab', 'Save Video As', 'Copy Video Address', 'Inspect']);
  assert.deepEqual(await menuFor('audio', `blob:${url}1`),
    ['Open Audio in New Tab (off)', 'Save Audio As (off)', 'Copy Audio Address', 'Inspect']);
  console.log('PASS: videos and audio have their own menu');
} finally {
  await mira.quit();
  server.close();
}
