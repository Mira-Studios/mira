// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>External</title>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const link = `http://127.0.0.1:${(server.address() as { port: number }).port}/external`;
const mira = await startMira('external-links');
// A view that is still attaching has no address yet.
const addresses = (index: number) => mira.evaluate<string[]>(`[...document.querySelectorAll('webview')].map(view => {
  try { return view.getURL(); } catch { return ''; }
})`, index);

try {
  await mira.saveSettings({ openExternalLinksInNewWindow: false });
  await mira.invoke('window-new-private');
  await mira.windowReady(1);
  await mira.command('window-show', { index: 1 });
  await mira.command('open-external-url', { value: link });
  await mira.until(async () => (await addresses(0)).includes(link), 'External links open in a regular window');
  assert.ok(!(await addresses(1)).includes(link), 'External links stay out of private windows');
  console.log('PASS: external links avoid private windows');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
