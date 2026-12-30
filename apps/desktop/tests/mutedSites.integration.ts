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
const root = fs.mkdtempSync(path.join(temporaryRoot, 'muted-sites-ui-'));
const data = path.join(root, 'data');
const fixture = path.join(root, 'app');
fs.mkdirSync(data);
fs.mkdirSync(fixture);
fs.writeFileSync(path.join(data, 'app-state.json'), JSON.stringify({ onboardingCompleted: true }));
fs.writeFileSync(
  path.join(fixture, 'package.json'),
  JSON.stringify({
    name: 'mira-muted-sites-test',
    type: 'module',
    main: fileURLToPath(new URL('profileWorker.electron.ts', import.meta.url)),
  }),
);
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>Muted sites</title><body>page</body>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
assert.ok(address && typeof address !== 'string');
// Same server, different host name: a different site.
const site = `http://127.0.0.1:${address.port}/`;
const other = `http://localhost:${address.port}/`;
const environment: NodeJS.ProcessEnv = {
  ...process.env,
  MIRA_TEST_USER_DATA_DIR: data,
  MIRA_PROFILE_TEST_CONTROL: root,
  MIRA_PERMISSION_TEST: '1',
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
async function command<T = unknown>(action: string, values: Record<string, unknown> = {}): Promise<T> {
  const id = randomUUID();
  fs.writeFileSync(path.join(root, 'default-command.json'), JSON.stringify({ id, action, ...values }));
  const response = path.join(root, `default-${id}.json`);
  await until(() => fs.existsSync(response), `${action} responds`);
  const result = JSON.parse(fs.readFileSync(response, 'utf8'));
  assert.ok(result.ok, result.error);
  return result.result;
}
const evaluate = <T = unknown>(code: string, index = 0) => command<T>('eval', { code, index });
const settings = (values: Record<string, unknown>) =>
  evaluate(
    `localStorage.setItem('mira.settings.browser.v1', JSON.stringify({...JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}'), ...${JSON.stringify(values)}})); window.dispatchEvent(new Event('mira:settings-changed')); true`,
  );
const invoke = (channel: string, ...args: unknown[]) =>
  evaluate(`window.electron.ipcRenderer.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)})`);
const count = async () => (await command<{ windows: number[] }>('snapshot')).windows.length;
/** Each open page as [url, audio muted], read from the guests themselves. */
const guests = () => evaluate<[string, boolean | null][]>(`[...document.querySelectorAll('webview')].map(view => {
  try { return [view.getURL(), view.isAudioMuted()]; } catch { return [view.getURL(), null]; }
})`);
const mutedSites = async () => (await evaluate<{ mutedSites: string[] }>(
  `JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}')`,
)).mutedSites;
const menu = async (label: string) => {
  await evaluate(`document.querySelector('.theme-tab-selected').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:160,clientY:20}));true`);
  await until(async () => await evaluate<boolean>(`Array.from(document.querySelectorAll('[role="menuitem"]')).some(item=>item.textContent.trim()===${JSON.stringify(label)})`), `${label} is in the tab menu`);
  await evaluate(`Array.from(document.querySelectorAll('[role="menuitem"]')).find(item=>item.textContent.trim()===${JSON.stringify(label)}).click();true`);
};
/** Every guest is silent exactly when it is on the muted site. */
const silencedOnly = (muted: string) => async (pages: [string, boolean | null][]) =>
  pages.every(([url, isMuted]) => isMuted === url.startsWith(muted));

try {
  await until(() => fs.existsSync(path.join(root, 'default-ready.json')), 'Electron ready');
  await until(async () => (await count()) > 0, 'Browser opens');
  await until(async () => await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`), 'Renderer ready');
  await settings({ animationsEnabled: false, nativeTextFieldContextMenu: false });

  await invoke('tab-open-url-in-new-tab', site);
  await until(async () => (await guests()).some(([url, isMuted]) => url === site && isMuted === false), 'Page plays sound by default');

  await menu('Mute Site');
  await until(async () => silencedOnly('http://127.0.0.1')(await guests()), 'Muting a site silences its open tabs');
  assert.deepEqual(await mutedSites(), ['127.0.0.1']);
  assert.equal(await evaluate(`!!document.querySelector('.theme-tab-selected [aria-label="Unmute tab"]')`), true, 'The speaker shows the site is silent');

  await invoke('tab-open-url-in-new-tab', other);
  await until(async () => (await guests()).some(([url]) => url === other), 'Other host opens');
  await until(async () => silencedOnly('http://127.0.0.1')(await guests()), 'Another host on the same machine keeps its sound');
  assert.deepEqual(await mutedSites(), ['127.0.0.1'], 'Other hosts are not added');

  await invoke('tab-open-url-in-new-tab', site);
  await until(async () => (await guests()).filter(([url]) => url === site).length === 2 && silencedOnly('http://127.0.0.1')(await guests()), 'A new tab on a muted site starts silent');

  await evaluate(`document.querySelector('.theme-tab-selected [aria-label="Unmute tab"]').click();true`);
  await until(async () => (await guests()).every(([, isMuted]) => isMuted === false), 'The speaker unmutes every tab of the site');
  assert.deepEqual(await mutedSites(), [], 'The speaker removes the site from the list');

  await menu('Mute Site');
  await until(async () => silencedOnly('http://127.0.0.1')(await guests()), 'Muting again silences the site');
  await menu('Unmute Site');
  await until(async () => (await guests()).every(([, isMuted]) => isMuted === false), 'Unmute Site restores sound');
  assert.deepEqual(await mutedSites(), []);

  await settings({ mutedSites: ['127.0.0.1'] });
  await until(async () => silencedOnly('http://127.0.0.1')(await guests()), 'A changed list applies to open tabs at once');
  await settings({ mutedSites: [] });
  await until(async () => (await guests()).every(([, isMuted]) => isMuted === false), 'Clearing the list restores every tab');
  console.log('PASS: muted sites stay silent');
} finally {
  child.kill();
  server.close();
}
