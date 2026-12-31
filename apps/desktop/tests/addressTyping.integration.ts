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
const mira = await startMira('address-typing');
const { until, evaluate } = mira;
const field = `document.querySelector('.address-input')`;
const address = () => evaluate<string>(`${field}.value`);
const type = (value: string) => evaluate(`(() => {
  ${field}.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(${field}, ${JSON.stringify(value)});
  ${field}.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
/** Waits until Mira knows that the page changed its own address. */
const changeAddress = async (hash: string) => {
  await mira.inPage(`location.hash = ${JSON.stringify(hash)}; true`);
  await until(async () => (await evaluate<string>(`document.querySelector('webview').getAttribute('data-mira-tracked-src')`)).endsWith(hash), 'The page address changes');
};

try {
  await mira.open(url);
  await until(async () => (await address()) === url, 'The address is shown');
  await changeAddress('#one');
  await until(async () => (await address()) === `${url}#one`, 'An unfocused address bar follows the page');

  await type('half an addr');
  await changeAddress('#two');
  assert.equal(await address(), 'half an addr', 'Typing survives a page that changes its address');

  await evaluate(`${field}.blur(); true`);
  await changeAddress('#three');
  await until(async () => (await address()) === `${url}#three`, 'The address bar follows the page again once it loses focus');

  await type('left behind');
  await mira.open('mira://History');
  await until(async () => /^mira:\/\/History/i.test(await address()), 'Another tab shows its own address');
  console.log('PASS: typed addresses survive page changes');
} finally {
  await mira.quit();
  server.close();
}
