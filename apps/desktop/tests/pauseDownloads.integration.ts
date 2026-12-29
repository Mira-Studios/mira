// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMira } from './miraApp.ts';

let dropDownload = () => {};
let serverDown = false;
const ranges: number[] = [];
const file = Buffer.from(Array.from({ length: 600_000 }, (_, i) => i % 251));
const server = createServer((request, response) => {
  if (request.url !== '/resume.bin') {
    response.setHeader('content-type', 'text/html');
    response.end('<title>Source</title>');
    return;
  }
  if (serverDown) { request.socket.destroy(); return; }
  // Drops the connection halfway, then serves the rest from the requested byte.
  const offset = Number(/bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0);
  ranges.push(offset);
  response.writeHead(offset ? 206 : 200, {
    'content-disposition': 'attachment; filename="resume.bin"', 'content-type': 'application/octet-stream',
    'accept-ranges': 'bytes', etag: '"one"', 'content-length': file.length - offset,
    ...(offset ? { 'content-range': `bytes ${offset}-${file.length - 1}/${file.length}` } : {}),
  });
  if (offset) response.end(file.subarray(offset));
  else { response.write(file.subarray(0, 300_000)); dropDownload = () => response.destroy(); }
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'mira-downloads-'));
const mira = await startMira('pause-downloads', { MIRA_DOWNLOAD_TEST_DIR: downloads });
const { until, evaluate } = mira;
const popup = `document.querySelector('[data-download-popup]')`;
const popupText = () => evaluate<string>(`${popup}?.textContent ?? ''`);
const popupButton = (label: string) => evaluate<boolean>(`(() => {
  const button = [...${popup}.querySelectorAll('button')].find(item => item.textContent.trim() === '${label}');
  button?.click();
  return !!button;
})()`);

try {
  await mira.open(`${url}/source`);
  await mira.inPage(`location.href = '/resume.bin'; true`);
  await until(() => evaluate<boolean>(`!!document.querySelector('[data-download-button]')`), 'The download button shows');
  await mira.click('[data-download-button]');
  await until(async () => (await popupText()).includes('resume.bin'), 'The popup lists the download');
  await until(() => popupButton('Pause'), 'A running download can be paused');
  await until(async () => (await popupText()).includes('Paused, '), 'The popup shows the pause');
  assert.ok(await popupButton('Resume'), 'A paused download can be resumed');
  await until(async () => !(await popupText()).includes('Paused, '), 'The download continues');
  // Chromium retries a few times by itself before giving up.
  serverDown = true;
  dropDownload();
  await until(async () => (await popupText()).includes('Error: interrupted'), 'A lost connection is shown');
  serverDown = false;
  await until(() => popupButton('Resume'), 'An interrupted download can be resumed');
  await until(async () => /resume\.bin\s*Completed/.test(await popupText()), 'The resumed download completes');
  assert.ok(ranges.length === 2 && ranges[1] > 0, `Resuming asks only for the missing part: ${ranges}`);
  assert.ok(fs.readFileSync(path.join(downloads, 'resume.bin')).equals(file), 'The resumed file is intact');
  console.log('PASS: downloads pause and resume');
} finally {
  await mira.quit();
  fs.rmSync(downloads, { recursive: true, force: true });
  server.closeAllConnections();
  server.close();
}
