// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { BlockRules } from '../electron/blockRules.ts';
import { startMira } from './miraApp.ts';

let adRequests = 0;
const server = createServer((request, response) => {
  if (request.headers.host?.startsWith('ads.localhost')) adRequests++;
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Page</title>${request.url?.startsWith('/with-ads')
    ? `<iframe src="http://ads.localhost:${port}/ad"></iframe>` : ''}`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address() as { port: number };
const url = `http://127.0.0.1:${port}`;
const mira = await startMira('ad-blocking');

try {
  await mira.open(`${url}/with-ads-off`);
  assert.equal(adRequests, 1, 'Ads load while blocking is off');
  // A fresh rule cache, so nothing is downloaded.
  fs.writeFileSync(path.join(mira.data, 'Profiles/default/adblock-rules.v2.bin'), BlockRules.from(['ads.localhost']).serialize());
  await mira.saveSettings({ adBlockEnabled: true, trackerBlockEnabled: false });
  await mira.until(() => mira.profileFile('app-state.json').adBlockEnabled === true, 'Ad blocking is remembered');
  await mira.open(`${url}/with-ads-on`);
  assert.equal(adRequests, 1, 'Blocked ads are never requested');
  await mira.restart();
  await mira.open(`${url}/with-ads-after-restart`);
  assert.equal(adRequests, 1, 'Blocking applies again after a restart');
  await mira.open(`http://ads.localhost:${port}/direct`);
  assert.ok(adRequests >= 2, 'A listed site works when opened directly');
  console.log('PASS: ad blocking');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
