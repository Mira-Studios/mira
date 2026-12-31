// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { startMira } from './miraApp.ts';

// Stands in for a DNS provider. It has no certificate, so it only shows who asks and never answers.
let lookups = 0;
const server = createServer((socket) => { lookups++; socket.destroy(); });
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = `https://127.0.0.1:${(server.address() as { port: number }).port}/dns-query`;
const mira = await startMira('secure-dns');
const { until, evaluate } = mira;
const choose = (selector: string, value: string, type: string, event: string) => evaluate(`(() => {
  const field = document.querySelector('${selector}');
  Object.getOwnPropertyDescriptor(${type}.prototype, 'value').set.call(field, ${JSON.stringify(value)});
  field.dispatchEvent(new Event('${event}', { bubbles: true }));
  return true;
})()`);
const lookUp = (name: string) => mira.invoke('tab-open-url-in-new-tab', [`https://${name}.invalid-site.example/`]);

try {
  await mira.open('mira://Settings#section=privacy-security');
  await until(() => evaluate<boolean>(`document.querySelector('#secure-dns')?.value === 'automatic'`), 'Automatic is the default');
  await choose('#secure-dns', 'custom', 'HTMLSelectElement', 'change');
  await until(() => evaluate<boolean>(`!!document.querySelector('#secure-dns-server')`), 'The address can be entered');
  await choose('#secure-dns-server', address, 'HTMLInputElement', 'input');
  await until(() => evaluate<boolean>(`!document.querySelector('#secure-dns-server ~ button').disabled`), 'The address can be saved');
  assert.equal(lookups, 0);
  await mira.click('#secure-dns-server ~ button');
  await until(() => { try { return mira.profileFile('secure-dns.v1.json').provider === 'custom'; } catch { return false; } }, 'The choice is saved');
  await lookUp('one');
  await until(() => lookups > 0, 'Lookups go to the chosen provider');
  await mira.restart();
  lookups = 0;
  await lookUp('two');
  await until(() => lookups > 0, 'The provider is used after a restart');
  console.log('PASS: secure DNS');
} finally {
  await mira.quit();
  server.close();
}
