// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const temporaryRoot = path.resolve(desktop, '../../.tmp');
fs.mkdirSync(temporaryRoot, { recursive: true });
const root = fs.mkdtempSync(path.join(temporaryRoot, 'browsing-'));
const data = path.join(root, 'data');
const fixture = path.join(root, 'app');
fs.mkdirSync(data);
fs.mkdirSync(fixture);
fs.writeFileSync(path.join(data, 'app-state.json'), JSON.stringify({ onboardingCompleted: true }));
fs.writeFileSync(
  path.join(fixture, 'package.json'),
  JSON.stringify({
    name: 'mira-browsing-test',
    type: 'module',
    main: fileURLToPath(new URL('profileWorker.electron.ts', import.meta.url)),
  }),
);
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
  if (request.url === '/slow') {
    // Finish parsing well after the 1.5 second duplicate-visit window.
    response.write('<title>Slow page</title>' + ' '.repeat(2048));
    setTimeout(() => response.end('<p>Done</p>'), 1900);
    return;
  }
  response.end(`<title>Page ${request.url}</title><h1>Ready</h1><script>
    addEventListener('keydown', event => { if (event.key === 'Escape') window.escaped = true; });
  </script>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
assert.ok(address && typeof address !== 'string');
const url = `http://127.0.0.1:${address.port}`;
const environment = {
  ...process.env,
  MIRA_TEST_USER_DATA_DIR: data,
  MIRA_PROFILE_TEST_CONTROL: root,
  MIRA_DOWNLOAD_TEST_DIR: root,
};
delete environment.ELECTRON_RUN_AS_NODE;
const child = spawn(createRequire(import.meta.url)('electron') as string, [fixture], {
  cwd: desktop,
  env: environment,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let diagnostics = '';
child.stderr.on('data', (value) => {
  diagnostics += String(value);
});
child.stdout.on('data', (value) => {
  diagnostics += String(value);
});
async function until(check: () => boolean | Promise<boolean>, message: string, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, `${message}\n${diagnostics.slice(-2000)}`);
    await delay(60);
  }
}
async function command<T = unknown>(
  action: string,
  values: Record<string, unknown> = {},
): Promise<T> {
  const id = randomUUID();
  fs.writeFileSync(
    path.join(root, 'default-command.json'),
    JSON.stringify({ id, action, ...values }),
  );
  const response = path.join(root, `default-${id}.json`);
  await until(() => fs.existsSync(response), `${action} responds`);
  const result = JSON.parse(fs.readFileSync(response, 'utf8'));
  assert.ok(result.ok, result.error);
  return result.result;
}
const evaluate = <T = unknown>(code: string, index = 0) => command<T>('eval', { code, index });
const click = (selector: string) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
const invoke = <T = unknown>(channel: string, args: unknown[] = [], index = 0) => evaluate<T>(
  `window.electron.ipcRenderer.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)})`, index,
);
const inPage = <T = unknown>(code: string, index = 0) => evaluate<T>(`(() => {
  const views = [...document.querySelectorAll('webview')];
  const view = views.find(item => getComputedStyle(item).visibility === 'visible');
  if (!view) return null;
  // A guest that is still attaching can throw, or never answer.
  try {
    return Promise.race([
      view.executeJavaScript(${JSON.stringify(code)}).catch(() => null),
      new Promise(resolve => setTimeout(() => resolve(null), 1000)),
    ]);
  } catch { return null; }
})()`, index);
const openPage = async (page: string, index = 0) => {
  await invoke('tab-open-url-in-new-tab', [url + page], index);
  await until(async () => await inPage(`location.pathname + document.readyState`, index) === `${page}complete`, `${page} opens`);
};
const history = () => invoke<{ url: string; title: string }[]>('history-list');
const windowCount = async () => (await command<{ windows: number[] }>('snapshot')).windows.length;
const openUrls = (index: number) => evaluate<string[]>(
  `[...document.querySelectorAll('webview')].map(view => view.getURL())`, index,
);

try {
  await until(() => fs.existsSync(path.join(root, 'default-ready.json')), 'Electron ready');
  await until(async () => (await windowCount()) > 0, 'Browser opens');
  await until(async () => await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`), 'Browser ready');
  await evaluate(`localStorage.setItem('mira.settings.browser.v1', JSON.stringify({ openExternalLinksInNewWindow: false }));
    window.dispatchEvent(new Event('mira:settings-changed')); true`);

  await openPage('/first');
  await until(async () => (await history())[0]?.title === 'Page /first', 'History records the page title');
  await openPage('/slow');
  await delay(300);
  assert.deepEqual((await history()).map(entry => [entry.url.slice(url.length), entry.title]),
    [['/slow', 'Slow page'], ['/first', 'Page /first']], 'A slow page is recorded once');
  console.log('PASS: history titles and single visits');

  await openPage('/escape');
  await evaluate(`(() => {
    window.shortcuts = [];
    window.electron.ipcRenderer.on('app-shortcut', (_event, action) => window.shortcuts.push(action));
    const view = [...document.querySelectorAll('webview')].find(item => getComputedStyle(item).visibility === 'visible');
    view.focus();
    view.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    view.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    return true;
  })()`);
  await until(async () => await evaluate<boolean>(`window.shortcuts.includes('stop-loading')`), 'Mira still sees Escape');
  await until(async () => await inPage<boolean>('window.escaped === true') === true, 'The page receives Escape');
  console.log('PASS: Escape reaches the page');

  const pressed = await evaluate<Record<string, boolean>>(`(() => {
    const press = (target, key) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const input = document.querySelector('.address-input');
    return { home: press(input, 'Home'), end: press(input, 'End'), button: press(document.querySelector('.tab-new-tab-btn'), ' ') };
  })()`);
  assert.deepEqual(pressed, { home: false, end: false, button: false }, 'Focused controls keep their own keys');
  await invoke('tab-open-url-in-new-tab', ['mira://Settings']);
  await until(async () => await evaluate<boolean>(`(() => {
    const page = document.querySelector('.internal-page-scroll[data-active-page]');
    return !!page && page.scrollHeight > page.clientHeight + 200;
  })()`), 'Settings opens');
  const scrolled = await evaluate<number[]>(`(() => {
    const page = document.querySelector('.internal-page-scroll[data-active-page]');
    const press = key => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); return page.scrollTop; };
    return [press('ArrowDown'), press('PageDown'), press('Home')];
  })()`);
  assert.ok(scrolled[0] > 0 && scrolled[1] > scrolled[0] && scrolled[2] === 0, `Built-in pages scroll with the keyboard: ${scrolled}`);
  console.log('PASS: keyboard scrolling');

  const firstTab = await evaluate<string>(`document.querySelector('[data-tab-id]').dataset.tabId`);
  for (let i = 0; i < 25; i++) await click('.tab-new-tab-btn');
  const inView = (id: string) => evaluate<boolean>(`(() => {
    const tab = document.querySelector('[data-tab-id="${id}"]').getBoundingClientRect();
    return tab.width > 20 && tab.left >= 0 && tab.right <= innerWidth && !!document.querySelector('[data-tab-id="${id}"].theme-tab-selected');
  })()`);
  await until(async () => await inView(await evaluate<string>(`document.querySelector('.theme-tab-selected').dataset.tabId`)), 'A new tab scrolls into view');
  assert.equal(await inView(firstTab), false, 'The strip overflows');
  await command('shortcut', { value: 'activate-tab-index', payload: 1 });
  await until(async () => await inView(firstTab), 'Switching with the keyboard scrolls to the tab');
  console.log('PASS: the active tab stays in view');

  await invoke('window-new');
  await until(async () => (await windowCount()) === 2, 'Second window opens');
  await until(async () => await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`, 1), 'Second window ready');
  for (const index of [0, 1]) await evaluate(`(() => {
    window.downloadEvents = [];
    for (const name of ['download-start', 'download-done', 'download-error'])
      window.electron.ipcRenderer.on(name, () => window.downloadEvents.push(name));
    return true;
  })()`, index);
  await openPage('/download-source');
  await inPage(`location.href = '/file.bin'; true`);
  await until(async () => (await evaluate<string[]>('window.downloadEvents')).includes('download-start'), 'Download starts');
  await command('window-show', { index: 1 });
  finishDownload();
  await until(() => fs.existsSync(path.join(root, 'file.bin')), 'Download is saved');
  await until(async () => (await evaluate<string[]>('window.downloadEvents')).includes('download-done'), 'The source window hears about completion');
  assert.deepEqual(await evaluate('window.downloadEvents', 1), [], 'Other windows are not told');
  console.log('PASS: downloads finish in their own window');

  await invoke('window-new-private');
  await until(async () => (await windowCount()) === 3, 'Private window opens');
  await until(async () => await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`, 2), 'Private window ready');
  await command('window-show', { index: 2 });
  await command('open-external-url', { value: `${url}/external` });
  await until(async () => (await Promise.all([await openUrls(0), await openUrls(1)])).flat().includes(`${url}/external`),
    'External links open in a regular window');
  assert.ok(!(await openUrls(2)).includes(`${url}/external`), 'External links stay out of private windows');
  console.log('PASS: external links avoid private windows');
} finally {
  try {
    await command('quit');
  } catch {
    /* Fixture only. */
  }
  if (child.exitCode === null) child.kill();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
