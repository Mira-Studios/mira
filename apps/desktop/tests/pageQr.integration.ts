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
const root = fs.mkdtempSync(path.join(temporaryRoot, 'page-qr-ui-'));
const data = path.join(root, 'data');
const fixture = path.join(root, 'app');
fs.mkdirSync(data);
fs.mkdirSync(fixture);
fs.writeFileSync(path.join(data, 'app-state.json'), JSON.stringify({ onboardingCompleted: true }));
fs.writeFileSync(
  path.join(fixture, 'package.json'),
  JSON.stringify({
    name: 'mira-page-qr-test',
    type: 'module',
    main: fileURLToPath(new URL('profileWorker.electron.ts', import.meta.url)),
  }),
);
const server = createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(request.url?.startsWith('/second') ? '<title>Second page</title><p>Next</p>' : '<title>QR test page</title><p>Local fixture</p>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
assert.ok(address && typeof address !== 'string');
const url = `http://127.0.0.1:${address.port}/`;
const environment: NodeJS.ProcessEnv = {
  ...process.env,
  MIRA_TEST_USER_DATA_DIR: data,
  MIRA_PROFILE_TEST_CONTROL: root,
  MIRA_NATIVE_MENU_TEST: '1',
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
const evaluate = <T = unknown>(code: string) => command<T>('eval', { code, index: 0 });
const click = (selector: string) =>
  evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
const settings = (values: Record<string, unknown>) =>
  evaluate(
    `localStorage.setItem('mira.settings.browser.v1', JSON.stringify({...JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}'), ...${JSON.stringify(values)}})); window.dispatchEvent(new Event('mira:settings-changed')); true`,
  );
const nativeMenuLabels = () => command<string[]>('menu-snapshot');
const selectNativeItem = (label: string) => command('menu-select', { value: label });
const dialogOpen = () => evaluate<boolean>(`!!document.querySelector('.qr-code-dialog')`);
const webviewShowsPage = (text: string) =>
  evaluate<boolean>(`document.querySelector('.theme-tab-selected')?.textContent.includes(${JSON.stringify(text)})`);
const openTabMenu = () =>
  evaluate(`document.querySelector('.theme-tab-selected').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:160,clientY:20}));true`);
const openPageMenu = (pageURL: string) =>
  evaluate(`(() => {
    const view = [...document.querySelectorAll('webview')].find((item) => getComputedStyle(item).visibility === 'visible');
    return window.electron.ipcRenderer.invoke('webview-show-native-context-menu', {
      webContentsId: view.getWebContentsId(),
      tabId: document.querySelector('.theme-tab-selected').dataset.tabId,
      x: 300,
      y: 300,
      params: { pageURL: ${JSON.stringify(pageURL)}, editFlags: {} },
      context: { canGoBack: false, canGoForward: false, sourceUrl: ${JSON.stringify(pageURL)} },
    });
  })(); true`);
const openQrFromTab = async () => {
  await openTabMenu();
  await until(async () => (await nativeMenuLabels()).includes('Show QR Code'), 'Tab menu offers Show QR Code');
  await selectNativeItem('Show QR Code');
  await until(dialogOpen, 'Tab QR dialog opens');
};
const openQrFromPage = async (pageURL: string) => {
  await openPageMenu(pageURL);
  await until(async () => (await nativeMenuLabels()).includes('Show QR Code'), 'Page menu offers Show QR Code');
  await selectNativeItem('Show QR Code');
  await until(dialogOpen, 'Page QR dialog opens');
};
const closeDialog = () => evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);

try {
  await until(() => fs.existsSync(path.join(root, 'default-ready.json')), 'Electron ready');
  await until(async () => { try { return await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`); } catch { return false; } }, 'Browser ready');
  await settings({ animationsEnabled: false, disableNewTabIntro: true, nativeTextFieldContextMenu: true });

  // Internal pages have no QR code.
  await evaluate(`document.querySelector('.theme-tab-selected').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:160,clientY:20}));true`);
  await until(async () => (await nativeMenuLabels()).includes('Reload'), 'Tab menu opens on an internal page');
  assert.equal((await nativeMenuLabels()).includes('Show QR Code'), false, 'Internal pages have no QR code');

  await evaluate(`window.electron.ipcRenderer.invoke('tab-open-url-in-new-tab', ${JSON.stringify(url)})`);
  await until(() => webviewShowsPage('QR test page'), 'Test page loads in the selected tab');

  await openQrFromTab();
  assert.equal(await evaluate<string>(`document.querySelector('.qr-code-address').textContent`), url, 'Dialog shows the address');
  assert.equal(await evaluate<boolean>(`!!document.querySelector('.qr-code-image svg')`), true, 'Dialog draws the code as SVG');
  assert.equal(await evaluate<string>(`document.activeElement?.getAttribute('aria-label')`), 'Close', 'Focus moves into the dialog');
  await command('screenshot', { file: path.join(root, 'page-qr.png') });
  await closeDialog();
  await until(async () => !(await dialogOpen()), 'Escape closes the dialog');

  await openQrFromPage(url);
  await evaluate(`document.querySelector('.tab-interaction-layer .site-interaction-backdrop').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));true`);
  await until(async () => !(await dialogOpen()), 'A click outside closes the dialog');

  await openQrFromPage(url);
  await evaluate(`(() => { const view = [...document.querySelectorAll('webview')].find((item) => getComputedStyle(item).visibility === 'visible'); view.src = ${JSON.stringify(`${url}second`)}; return true; })()`);
  await until(async () => !(await dialogOpen()), 'Navigating the page closes the dialog');
  await until(() => webviewShowsPage('Second page'), 'Second page loads');

  await openQrFromTab();
  await click('.tab-new-tab-btn');
  await until(async () => !(await dialogOpen()), 'Switching tabs closes the dialog');

  await evaluate(`window.electron.ipcRenderer.invoke('tab-open-url-in-new-tab', ${JSON.stringify(url + 'a'.repeat(2100))})`);
  await until(() => webviewShowsPage('QR test page'), 'Long address page loads');
  await openQrFromTab();
  assert.equal(await evaluate<string>(`document.querySelector('.qr-code-message')?.textContent`), 'This address is too long for a QR code.', 'Long addresses get a message instead of a code');
  assert.equal(await evaluate<boolean>(`!!document.querySelector('.qr-code-image svg')`), false, 'No code is drawn for a long address');
  await closeDialog();
  await until(async () => !(await dialogOpen()), 'Escape closes the long address dialog');

  console.log(`PASS: page QR code opens from the tab and page menus, closes on Escape, outside click, navigation and tab switch, and refuses too-long addresses.\nArtifacts: ${root}`);
} catch (failure) {
  try {
    console.error('UI:', await evaluate(`document.body.innerText`));
  } catch {
    /* Preserve failure. */
  }
  throw failure;
} finally {
  try {
    await command('quit');
  } catch {
    /* Only stop this fixture. */
  }
  if (child.exitCode === null) child.kill();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
