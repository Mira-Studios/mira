// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

// Collects what trackers read, in the page's first script.
const page = `<title>Page</title><style>@font-face { font-family: Calibri; src: local("Courier New") }</style><body><script>
onerror = (problem, _url, line) => { window.problem = problem + ' in line ' + line; };
onunhandledrejection = (event) => { window.problem = String(event.reason?.stack ?? event.reason); };
const canvas = document.body.appendChild(document.createElement('canvas'));
const context = canvas.getContext('2d');
context.fillStyle = '#4a7bc3'; context.fillRect(0, 0, 300, 150); context.fillStyle = '#fff'; context.fillText('Mira', 10, 20);
const width = (font) => { const span = document.body.appendChild(document.createElement('span')); span.textContent = 'mmmmmwwwwwiiiii';
  span.style.font = '40px ' + font; const result = span.getBoundingClientRect().width; span.remove(); return result; };
const frame = document.body.appendChild(document.createElement('iframe'));
const copy = frame.contentDocument.createElement('canvas').getContext('2d');
copy.drawImage(canvas, 0, 0);
const webgl = document.createElement('canvas').getContext('webgl');
const names = webgl?.getExtension('WEBGL_debug_renderer_info');
window.seen = {
  image: canvas.toDataURL(), again: canvas.toDataURL(), pixels: context.getImageData(0, 0, 300, 150).data.join(), framePixels: copy.getImageData(0, 0, 300, 150).data.join(),
  cores: navigator.hardwareConcurrency, frameCores: frame.contentWindow.navigator.hardwareConcurrency, memory: navigator.deviceMemory,
  // Missing where the test has no graphics. fingerprint.test.ts covers it.
  graphics: names && webgl.getParameter(names.UNMASKED_RENDERER_WEBGL),
  rockwell: width('Rockwell, monospace'), monospace: width('monospace'), courier: width('"Courier New"'),
  native: [canvas.toDataURL, context.getImageData, Object.getOwnPropertyDescriptor(Navigator.prototype, 'hardwareConcurrency').get].every((item) => /\\[native code\\]/.test(Function.prototype.toString.call(item))),
};
(async () => {
  seen.ownFont = width('Calibri, monospace');
  const audio = new OfflineAudioContext(1, 5000, 44100);
  const tone = audio.createOscillator(); tone.connect(audio.destination); tone.start();
  const buffer = await audio.startRendering();
  seen.audio = buffer.getChannelData(0).join(); seen.audioAgain = buffer.getChannelData(0).join();
  await document.fonts.load('40px Calibri'); seen.ownFont = width('Calibri, monospace');
  seen.done = true;
})();
</script>`;
type Seen = Record<'image' | 'again' | 'pixels' | 'framePixels' | 'audio' | 'audioAgain' | 'graphics', string>
  & Record<'cores' | 'frameCores' | 'memory' | 'rockwell' | 'monospace' | 'courier' | 'ownFont', number> & { native: boolean };
const server = http.createServer((_request, response) => { response.setHeader('content-type', 'text/html'); response.end(page); });
await new Promise<void>((resolve) => server.listen(0, resolve));
const { port } = server.address() as AddressInfo;
const mira = await startMira('fingerprint');
let visits = 0;
const visit = async (host: string): Promise<Seen> => {
  await mira.open(`http://${host}:${port}/${++visits}`);
  await mira.until(async () => {
    assert.equal(await mira.inPage('window.problem'), null, 'The page works');
    return !!await mira.inPage('window.seen?.done');
  }, 'The page is measured');
  return (await mira.inPage<Seen>('window.seen'))!;
};
/** The largest change of a color, out of 255. */
const difference = (a: string, b: string) => { const other = b.split(','); return a.split(',').reduce((most, value, i) => Math.max(most, Math.abs(Number(value) - Number(other[i]))), 0); };

try {
  const plain = await visit('127.0.0.1');
  assert.equal((await visit('localhost')).image, plain.image, 'Sites see the same picture while it is off');

  await mira.saveSettings({ fingerprintProtection: true });
  const first = await visit('127.0.0.1');
  assert.notEqual(first.image, plain.image, 'The picture changes');
  assert.equal(first.image, first.again, 'Repeated reads agree');
  assert.equal(difference(first.pixels, plain.pixels), 1, 'The change is invisible');
  assert.equal(first.framePixels, first.pixels, 'An empty frame does not show the real picture');
  assert.notEqual(first.audio, plain.audio, 'Sound changes');
  assert.equal(first.audio, first.audioAgain);
  assert.ok([4, 8].includes(first.cores) && [4, 8].includes(first.memory) && first.frameCores === first.cores);
  assert.ok(!first.graphics || first.graphics === 'ANGLE', `Graphics are hidden: ${first.graphics}`);
  assert.equal(first.rockwell, first.monospace, 'An extra font looks like it is missing');
  assert.equal(first.ownFont, first.courier, 'A site can still use its own font of that name');
  assert.ok(first.native, 'Changed functions look built in');
  assert.equal((await visit('127.0.0.1')).image, first.image, 'A site sees the same picture again');
  assert.notEqual((await visit('localhost')).image, first.image, 'Another site sees a different one');

  await mira.click('[title="Site settings"]');
  await mira.until(async () => await mira.evaluate(`!!document.querySelector('#fingerprint-site')`), 'The site panel has a switch');
  await mira.click('#fingerprint-site');
  assert.equal((await visit('localhost')).image, plain.image, 'A site can be left out');

  await mira.restart();
  const later = await visit('127.0.0.1');
  assert.ok(later.image !== plain.image && later.image !== first.image, 'It stays on, with new noise after a restart');
  await mira.saveSettings({ fingerprintProtection: false });
  assert.equal((await visit('127.0.0.1')).image, plain.image, 'It can be turned off');
  console.log('PASS: websites see less about the computer');
} finally {
  await mira.quit();
  server.close();
}
