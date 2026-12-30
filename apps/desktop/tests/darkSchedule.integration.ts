// Build the renderer before running this isolated Electron flow test.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMira } from './miraApp.ts';

const server = http.createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>Page</title><body style="background: white">');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const mira = await startMira('dark-schedule');
const { until, evaluate } = mira;
/** The color a visible page is really painted with: red, green, blue. */
const color = () => evaluate<number[] | null>(`(async () => {
  const view = [...document.querySelectorAll('webview')].find((item) => getComputedStyle(item).visibility === 'visible');
  const image = new Image();
  image.src = (await view.capturePage()).toDataURL();
  await image.decode();
  const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
  context.drawImage(image, 0, 0);
  return [...context.getImageData(image.width / 2, image.height / 2, 1, 1).data].slice(0, 3);
})().catch(() => null)`);
const shows = (check: (rgb: number[]) => boolean, message: string) => until(async () => { const rgb = await color(); return !!rgb && check(rgb); }, message);
const light = (rgb: number[]) => rgb.every((value) => value > 240);
const dark = (rgb: number[]) => rgb.every((value) => value < 60);
/** The 'HH:MM' clock time the given number of minutes from now falls on. */
const clock = (minutes: number) => {
  const time = new Date(Date.now() + minutes * 60_000);
  return `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
};

try {
  await mira.open(url);
  await mira.saveSettings({ darkPages: true, darkPagesWhen: 'evening', darkPagesFrom: clock(-30), darkPagesTo: clock(30) });
  await shows(dark, 'An evening span that includes now darkens pages');
  await mira.saveSettings({ darkPagesFrom: clock(30), darkPagesTo: clock(60) });
  await shows(light, 'An evening span that excludes now keeps pages light');

  const systemDark = await evaluate<boolean>(`matchMedia('(prefers-color-scheme: dark)').matches`);
  await mira.saveSettings({ darkPagesWhen: 'system' });
  await shows(systemDark ? dark : light, 'System mode follows the system color scheme');
  await mira.saveSettings({ darkPages: false });
  await shows(light, 'Turning it off restores the page');
  console.log('PASS: dark pages follow their schedule');
} finally {
  await mira.quit();
  server.close();
}
