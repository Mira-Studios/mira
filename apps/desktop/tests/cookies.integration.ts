// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

let port = 0;
const received: Record<string, string> = {};
const server = createServer((request, response) => {
  const target = new URL(request.url ?? '/', `http://${request.headers.host}`);
  received[target.pathname] = request.headers.cookie ?? '';
  response.setHeader('content-type', 'text/html');
  response.setHeader('set-cookie', 'header=1; Max-Age=9999; SameSite=None; Secure; Path=/');
  response.end(`<script>document.cookie = 'script=1; Max-Age=9999; SameSite=None; Secure; Path=/';</script>
    ${target.pathname.startsWith('/top') ? `<iframe src="http://other.localhost:${port}/frame${target.pathname}"></iframe>` : ''}`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
port = (server.address() as { port: number }).port;
const page = (name: string) => `http://site.localhost:${port}/${name}`;
const mira = await startMira('cookies');
const { until, evaluate, invoke, inPage } = mira;
const both = ['header=1', 'script=1'];
const sent = (path: string) => (received[path] ?? '').split('; ').filter(Boolean).sort();

// Earlier Settings tabs stay open in the background, so look for the one on screen.
const select = `[...document.querySelectorAll('#cookie-mode')].find((item) => item.checkVisibility({ visibilityProperty: true }))`;
const showSetting = async () => {
  await invoke('tab-open-url-in-new-tab', ['mira://Settings#section=privacy-security&subsection=cookies']);
  await until(() => evaluate<boolean>(`!!${select}`), 'Cookie settings open');
};
const choose = async (mode: string) => {
  await showSetting();
  await evaluate(`(() => {
    const select = ${select};
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(mode)});
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await until(() => mira.profileFile('app-state.json').cookieMode === mode, `${mode} is saved`);
};
const restartNotice = () => evaluate<boolean>(`document.body.innerText.includes('Restart Mira to finish')`);

try {
  await mira.open(page('top1'));
  await mira.open(page('top2'));
  await until(() => '/frame/top2' in received, 'Embedded page loads');
  assert.deepEqual(sent('/top2'), both, 'Cookies work by default');
  assert.deepEqual(sent('/frame/top2'), both, 'Embedded sites can use cookies by default');
  console.log('PASS: cookies are allowed by default');

  await choose('block-all');
  assert.equal(await restartNotice(), false, 'Blocking every cookie needs no restart');
  await mira.open(page('top3'));
  assert.deepEqual(sent('/top3'), [], 'Saved cookies are not sent');
  await mira.open(`http://new.localhost:${port}/fresh`);
  await until(async () => await inPage('document.cookie') === '', 'New cookies are not kept');
  await mira.open(`http://new.localhost:${port}/again`);
  assert.deepEqual(sent('/again'), []);
  await invoke('window-new-private');
  await mira.windowReady(1);
  await mira.open(page('private1'), 1);
  await mira.open(page('private2'), 1);
  assert.deepEqual(sent('/private2'), [], 'Private windows block them too');
  await choose('all');
  await mira.open(page('top4'));
  assert.deepEqual(sent('/top4'), both, 'Saved cookies come back when allowed again');
  console.log('PASS: blocking every cookie');

  await choose('block-other-sites');
  await until(restartNotice, 'The restart is explained');
  await mira.restart();
  await mira.open(page('top5'));
  await until(() => '/frame/top5' in received, 'Embedded page loads after the restart');
  assert.deepEqual(sent('/top5'), both, 'The visited site keeps its cookies');
  assert.deepEqual(sent('/frame/top5'), [], 'Embedded sites receive none');
  await showSetting();
  await until(async () => await evaluate(`${select}?.value`) === 'block-other-sites', 'The choice is shown');
  assert.equal(await restartNotice(), false, 'No restart is needed any more');
  console.log('PASS: blocking cookies from other sites');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
