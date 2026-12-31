// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { startMira } from './miraApp.ts';

const server = createServer((request, response) => {
  if (request.url === '/file.txt') {
    response.setHeader('content-disposition', 'attachment; filename="file.txt"');
    response.end('content');
    return;
  }
  response.setHeader('content-type', 'text/html');
  response.end('<title>Source</title>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const mira = await startMira('download-folder');
const { until, evaluate } = mira;
const folder = path.join(mira.root, 'files');
fs.mkdirSync(folder);
const download = () => mira.inPage(`location.href = '/file.txt'; true`);

try {
  await mira.open('mira://Settings');
  await until(() => evaluate<boolean>(`document.querySelector('#download-ask')?.checked === true`), 'Mira asks by default');
  await mira.click('#download-ask');
  await until(() => evaluate<boolean>(`!!document.querySelector('[data-download-folder]').textContent`), 'The folder is shown');
  // Choosing a folder opens a system dialog, so write the choice and start again.
  const settings = path.join(mira.data, 'Profiles/default/downloads.v1.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, 'utf8')), { ask: false, folder: null });
  fs.writeFileSync(settings, JSON.stringify({ ask: false, folder }));
  await mira.restart();
  await mira.open(`${url}/`);
  await download();
  await until(() => fs.existsSync(path.join(folder, 'file.txt')), 'The file is saved without asking');
  await download();
  await until(() => fs.existsSync(path.join(folder, 'file (1).txt')), 'A second copy gets its own name');
  assert.equal(fs.readFileSync(path.join(folder, 'file.txt'), 'utf8'), 'content');
  console.log('PASS: download folder');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
