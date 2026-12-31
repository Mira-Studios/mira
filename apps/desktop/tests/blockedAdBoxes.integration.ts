// Build the renderer before running this isolated Electron flow test.
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

// This host is on Mira's built-in block list, so nothing is requested from it.
const ad = 'https://doubleclick.net/ad';
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Ads</title><iframe id="ad" src="${ad}"></iframe><img id="ad-image" src="${ad}.png">
    <iframe id="content" src="/content"></iframe>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const mira = await startMira('ad-boxes');

try {
  await mira.saveSettings({ adBlockEnabled: true });
  await mira.open(`http://127.0.0.1:${(server.address() as { port: number }).port}/page`);
  await mira.until(async () => await mira.inPage(`['ad', 'ad-image', 'content']
    .map(id => getComputedStyle(document.getElementById(id)).display !== 'none').join()`) === 'false,false,true',
  'Blocked ads leave no empty boxes');
  console.log('PASS: blocked ads are hidden');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
