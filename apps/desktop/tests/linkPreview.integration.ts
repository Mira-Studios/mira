// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Links</title><style>a { position: absolute; left: 0; width: 200px; height: 50px; }</style>
    <a style="top:0" href="/first?a=1">One</a><a style="top:50px" href="https://example.com/${'long-'.repeat(100)}">Two</a>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const mira = await startMira('link-preview');
const { until, evaluate } = mira;
const preview = () => evaluate<{ text: string; left: number; bottom: number; width: number } | null>(`(() => {
  const element = document.querySelector('.link-preview');
  if (!element) return null;
  const box = element.getBoundingClientRect();
  return { text: element.textContent, left: box.left, bottom: box.bottom, width: box.width };
})()`);

try {
  await mira.open(`${url}/`);
  const page = await evaluate<{ id: number; left: number; bottom: number; width: number }>(`(() => {
    const view = [...document.querySelectorAll('webview')].find(item => getComputedStyle(item).visibility === 'visible');
    const box = view.getBoundingClientRect();
    return { id: view.getWebContentsId(), left: box.left, bottom: box.bottom, width: box.width };
  })()`);
  const point = (x: number, y: number) => evaluate(`(() => {
    const view = [...document.querySelectorAll('webview')].find(item => item.getWebContentsId() === ${page.id});
    view.sendInputEvent({ type: 'mouseMove', x: ${x}, y: ${y} });
    return true;
  })()`);
  await until(async () => { await point(20, 20); return (await preview())?.text === `${url}/first?a=1`; }, 'The address of a link is shown');
  const shown = (await preview())!;
  assert.ok(Math.abs(shown.left - page.left) < 2 && Math.abs(shown.bottom - page.bottom) < 2, `It sits in the corner of the page: ${JSON.stringify([shown, page])}`);
  await point(20, 70);
  await until(async () => (await preview())?.text.startsWith('https://example.com/long-') === true, 'The next link replaces it');
  assert.ok((await preview())!.width <= page.width * 0.6 + 1, 'Long addresses are cut off');
  await point(400, 300);
  await until(async () => await preview() === null, 'It disappears away from links');
  await point(20, 20);
  await until(async () => await preview() !== null, 'It comes back');
  await mira.click('.tab-new-tab-btn');
  await until(async () => await preview() === null, 'Another tab does not show it');
  console.log('PASS: link preview');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
