// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

const server = http.createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>Page</title><body style="margin:0"><textarea spellcheck="true" lang="en-US" style="position:fixed;inset:0;font-size:40px">recieve it</textarea>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const mira = await startMira('spelling');
const { until, evaluate, inPage } = mira;
const menu = () => evaluate<string[]>(`[...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)`);
const view = `[...document.querySelectorAll('webview')].find((item) => getComputedStyle(item).visibility === 'visible')`;

try {
  // Mira's own menu can be read and clicked by a test, unlike the native one.
  await mira.saveSettings({ nativeTextFieldContextMenu: false });
  await mira.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  // A field is only checked once it is typed in.
  await inPage(`const field = document.querySelector('textarea'); field.focus(); field.setSelectionRange(99, 99); document.execCommand('insertText', false, ' now')`);
  await until(async () => {
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); (() => {
      const view = ${view}; view.focus();
      for (const type of ['mouseDown', 'mouseUp']) view.sendInputEvent({ type, x: 40, y: 25, button: 'right', clickCount: 1 });
    })(); true`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    return (await menu()).some((item) => item.includes('receive'));
  }, 'The menu offers the right word');
  assert.ok((await menu()).some((item) => item.includes('Add to Dictionary')), 'The word can be added to the dictionary');
  await evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent.includes('receive')).click(); true`);
  await until(async () => !!(await inPage<string>(`document.querySelector('textarea').value`))?.includes('receive'), 'The word is replaced');
  console.log('PASS: misspelled words can be corrected');
} finally {
  await mira.quit();
  server.close();
}
