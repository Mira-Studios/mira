// Build the renderer before running this isolated Electron flow test. Not run yet.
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
const root = fs.mkdtempSync(path.join(temporaryRoot, 'keep-tab-ui-'));
const data = path.join(root, 'data');
const fixture = path.join(root, 'app');
fs.mkdirSync(data);
fs.mkdirSync(fixture);
fs.writeFileSync(path.join(data, 'app-state.json'), JSON.stringify({ onboardingCompleted: true }));
fs.writeFileSync(
  path.join(fixture, 'package.json'),
  JSON.stringify({
    name: 'mira-keep-tab-test',
    type: 'module',
    main: fileURLToPath(new URL('profileWorker.electron.ts', import.meta.url)),
  }),
);
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(_request.url === '/two' ? '<title>Second page</title><p>two</p>' : '<title>First page</title><p>one</p>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
assert.ok(address && typeof address !== 'string');
fs.writeFileSync(
  path.join(data, 'site-permissions.json'),
  JSON.stringify({ origins: { '127.0.0.1': { unknown: 'allow' } } }),
);
const environment: NodeJS.ProcessEnv = {
  ...process.env,
  MIRA_TEST_USER_DATA_DIR: data,
  MIRA_PROFILE_TEST_CONTROL: root,
  MIRA_PERMISSION_TEST: '1',
};
delete environment.ELECTRON_RUN_AS_NODE;
let diagnostics = '';
function launch() {
const child = spawn(createRequire(import.meta.url)('electron') as string, [fixture], {
  cwd: desktop,
  env: environment,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stderr.on('data', (value) => {
  diagnostics += String(value);
});
child.stdout.on('data', (value) => {
  diagnostics += String(value);
});
return child;
}
const child = launch();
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
const urlFor = (path: string) => `http://127.0.0.1:${(server.address() as { port: number }).port}${path}`;
const settings = (values: Record<string, unknown>) =>
  evaluate(
    `localStorage.setItem('mira.settings.browser.v1', JSON.stringify({...JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}'), ...${JSON.stringify(values)}})); window.dispatchEvent(new Event('mira:settings-changed')); true`,
  );
const tabCount = () => evaluate<number>(`document.querySelectorAll('[data-tab-id]').length`);
const addressValue = () => evaluate<string>(`document.querySelector('.address-input').value`);
/** Types into the address field the way a user would, so suggestions open. */
const typeAddress = (text: string) => evaluate(`(()=>{const input=document.querySelector('.address-input');input.focus();input.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(text)});input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
const pressEnterOnSuggestion = async () => {
  // Hovering selects the row, which is what the Enter key then acts on.
  await evaluate(`Array.from(document.querySelectorAll('.address-suggestion')).find(row=>row.textContent.includes('Switch to tab')).dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));true`);
  await delay(100);
  await evaluate(`document.querySelector('.address-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));true`);
};
const openTabSuggestion = (urlText: string) => until(async () => await evaluate<boolean>(`Array.from(document.querySelectorAll('.address-suggestion')).some(row=>row.textContent.includes('Switch to tab'))`), `Switch to tab suggestion shows for ${urlText}`);
const navigateActive = (url: string) => evaluate(`(()=>{const input=document.querySelector('.address-input');input.focus();input.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(url)});input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return true})()`);

try {
  await until(() => fs.existsSync(path.join(root, 'default-ready.json')), 'Electron ready');
  await until(async () => { try { return await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`); } catch { return false; } }, 'Renderer ready');
  await settings({ tabStripPosition: 'top', sidebarEnabled: false, animationsEnabled: false });

  // The test server has no certificate, so keep Mira from upgrading its address to HTTPS.
  await evaluate(`localStorage.setItem('mira.unsecure-site.allowed.'+new URL(${JSON.stringify(urlFor('/one'))}).host,'1');true`);

  // Scenario 1: an empty New Tab is closed when its "Switch to tab" suggestion is clicked.
  await navigateActive(urlFor('/one'));
  await until(async () => await evaluate<boolean>(`document.body.textContent.includes('First page')`), 'First page loads');
  await command('shortcut', { value: 'new-tab' });
  await until(async () => await evaluate<boolean>(`document.querySelectorAll('[data-tab-id]').length===2`), 'Second tab opens');
  const beforeClick = await tabCount();
  await typeAddress(urlFor('/one'));
  await openTabSuggestion('the first tab');
  await evaluate(`Array.from(document.querySelectorAll('.address-suggestion')).find(row=>row.textContent.includes('Switch to tab')).click();true`);
  await until(async () => await tabCount() === beforeClick - 1, 'The empty New Tab closes');
  console.log('PASS: an empty New Tab closes after switching by click');

  // Scenario 2: the open tab has a page, so it stays open after switching by Enter.
  // It then shows its own address again when selected.
  await command('shortcut', { value: 'new-tab' });
  await navigateActive(urlFor('/two'));
  await until(async () => await evaluate<boolean>(`document.body.textContent.includes('Second page')`), 'Second page loads');
  const beforeEnter = await tabCount();
  await typeAddress(urlFor('/one'));
  await openTabSuggestion('the first tab');
  await pressEnterOnSuggestion();
  await until(async () => await evaluate<boolean>(`document.body.textContent.includes('First page')`), 'First page is shown after switching');
  await delay(300);
  assert.equal(await tabCount(), beforeEnter, 'The page tab stays open after switching by Enter');
  await evaluate(`Array.from(document.querySelectorAll('.theme-tab[data-tab-id]')).find(tab=>tab.textContent.includes('Second page')).click();true`);
  await until(async () => (await addressValue()).includes('/two'), 'The kept tab shows its own address, not the typed text');
  console.log('PASS: a tab with a page stays open when switching by Enter, and shows its own address');
} finally {
  try { await command('quit'); } catch { /* Fixture only. */ }
  if (child.exitCode === null) child.kill();
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
}
