// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

const server = createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  if (request.url === '/slow') {
    // Finish parsing well after the 1.5 second duplicate-visit window.
    response.write('<title>Slow page</title>' + ' '.repeat(2048));
    setTimeout(() => response.end('<p>Done</p>'), 1900);
  } else response.end(`<title>Page ${request.url}</title>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const mira = await startMira('history');
const history = () => mira.invoke<{ url: string; title: string }[]>('history-list');

try {
  await mira.open(`${url}/first`);
  await mira.until(async () => (await history())[0]?.title === 'Page /first', 'History records the page title');
  await mira.open(`${url}/slow`);
  await delay(300);
  assert.deepEqual((await history()).map((entry) => [entry.url.slice(url.length), entry.title]),
    [['/slow', 'Slow page'], ['/first', 'Page /first']], 'A slow page is recorded once');
  console.log('PASS: history titles and single visits');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
