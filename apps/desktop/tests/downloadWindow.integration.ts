// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMira } from './miraApp.ts';

let finishDownload = () => {};
const server = createServer((request, response) => {
  if (request.url === '/file.bin') {
    response.setHeader('content-disposition', 'attachment; filename="file.bin"');
    response.setHeader('content-type', 'application/octet-stream');
    response.write('start'.repeat(1000));
    finishDownload = () => response.end('end');
    return;
  }
  response.setHeader('content-type', 'text/html');
  response.end('<title>Source</title>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'mira-downloads-'));
const mira = await startMira('download-window', { MIRA_DOWNLOAD_TEST_DIR: downloads });
const { until, evaluate, invoke, inPage } = mira;
const events = (index = 0) => evaluate<string[]>('window.downloadEvents', index);

try {
  await invoke('window-new');
  await mira.windowReady(1);
  for (const index of [0, 1]) await evaluate(`(() => {
    window.downloadEvents = [];
    for (const name of ['download-start', 'download-done', 'download-error'])
      window.electron.ipcRenderer.on(name, () => window.downloadEvents.push(name));
    return true;
  })()`, index);
  await mira.open(`${url}/source`);
  await inPage(`location.href = '/file.bin'; true`);
  await until(async () => (await events()).includes('download-start'), 'Download starts');
  await mira.command('window-show', { index: 1 });
  finishDownload();
  await until(() => fs.existsSync(path.join(downloads, 'file.bin')), 'Download is saved');
  await until(async () => (await events()).includes('download-done'), 'The source window hears about completion');
  assert.deepEqual(await events(1), [], 'Other windows are not told');
  console.log('PASS: downloads finish in their own window');
} finally {
  await mira.quit();
  fs.rmSync(downloads, { recursive: true, force: true });
  server.closeAllConnections();
  server.close();
}
