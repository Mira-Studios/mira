// Build the renderer before running this isolated Electron flow test. Not yet run.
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
const root = fs.mkdtempSync(path.join(temporaryRoot, 'pinned-tabs-ui-'));
const data = path.join(root, 'data');
const fixture = path.join(root, 'app');
fs.mkdirSync(data);
fs.mkdirSync(fixture);
fs.writeFileSync(path.join(data, 'app-state.json'), JSON.stringify({ onboardingCompleted: true }));
fs.writeFileSync(
  path.join(fixture, 'package.json'),
  JSON.stringify({
    name: 'mira-vertical-address-test',
    type: 'module',
    main: fileURLToPath(new URL('profileWorker.electron.ts', import.meta.url)),
  }),
);
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>Sidebar preservation</title><input id="state" value="original">');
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
const settings = (values: Record<string, unknown>) =>
  evaluate(
    `localStorage.setItem('mira.settings.browser.v1', JSON.stringify({...JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}'), ...${JSON.stringify(values)}})); window.dispatchEvent(new Event('mira:settings-changed')); true`,
  );

const tabIds = () => evaluate<string[]>(`Array.from(document.querySelectorAll('.theme-tab[data-tab-id]')).map(tab=>tab.dataset.tabId)`);
const sleepingIds = () => evaluate<string[]>(`Array.from(document.querySelectorAll('.theme-tab[data-tab-id]')).filter(tab=>getComputedStyle(tab).borderTopStyle==='dashed').map(tab=>tab.dataset.tabId)`);
const selectedId = () => evaluate<string>(`document.querySelector('.theme-tab-selected')?.dataset.tabId`);
const openMenuAt = async (code: string) => {
  await evaluate(`(()=>{const target=${code};target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:60}));return true})()`);
  await until(async () => await evaluate<boolean>(`!!document.querySelector('[role="menu"]')`), 'Menu opens');
};
const closeMenu = async () => {
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
  await until(async () => !(await evaluate<boolean>(`!!document.querySelector('[role="menu"]')`)), 'Menu closes');
};
const menuItem = (label: string) => evaluate<{ enabled: boolean } | null>(`(()=>{const item=Array.from(document.querySelectorAll('[role="menuitem"]')).find(entry=>entry.textContent.trim()===${JSON.stringify(label)});return item?{enabled:!item.disabled}:null})()`);
const clickMenuItem = (label: string) => evaluate(`Array.from(document.querySelectorAll('[role="menuitem"]')).find(entry=>entry.textContent.trim()===${JSON.stringify(label)}).click();true`);
const sameIds = (actual: string[], expected: string[], message: string) =>
  assert.deepEqual([...actual].sort(), [...expected].sort(), `${message}: ${JSON.stringify(actual)}`);

try {
  await until(() => fs.existsSync(path.join(root, 'default-ready.json')), 'Electron ready');
  await until(async () => { try { return await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`); } catch { return false; } }, 'Renderer ready');
  // Keep the timer far away so only Sleep now can put tabs to sleep.
  await settings({ nativeTextFieldContextMenu: false, animationsEnabled: false, tabStripPosition: 'top', sidebarEnabled: false, tabSleepValue: 12, tabSleepUnit: 'hours', tabSleepMode: 'freeze' });
  const initialCount = (await tabIds()).length;
  for (let index = 0; index < 3; index++) { await command('shortcut', { value: 'new-tab' }); await delay(120); }
  await until(async () => (await tabIds()).length === initialCount + 3, 'Four tabs open');
  let ids = await tabIds();
  const active = await selectedId();
  assert.equal(active, ids.at(-1), 'The newest tab is active');
  assert.deepEqual(await sleepingIds(), [], 'No tab sleeps before the menu is used');

  // Sleep Tab sleeps a background tab and leaves the active tab awake.
  await openMenuAt(`document.querySelector('[data-tab-id="${ids[0]}"]')`);
  assert.ok((await menuItem('Sleep Tab'))?.enabled, 'Sleep Tab is enabled on a background tab');
  assert.ok((await menuItem('Sleep Other Tabs'))?.enabled, 'Sleep Other Tabs is enabled with background tabs');
  await clickMenuItem('Sleep Tab');
  await until(async () => (await sleepingIds()).includes(ids[0]), 'Sleep Tab puts the tab to sleep');
  await delay(1200);
  assert.ok((await sleepingIds()).includes(ids[0]), 'Sleep Tab is not undone by the timer or an effect');
  assert.ok(!(await sleepingIds()).includes(active), 'Sleep Tab leaves the active tab awake');

  // The active tab cannot be slept.
  await openMenuAt(`document.querySelector('[data-tab-id="${active}"]')`);
  assert.equal((await menuItem('Sleep Tab'))?.enabled, false, 'Sleep Tab is disabled on the active tab');
  await closeMenu();

  // Sleep Other Tabs keeps the chosen tab and the active tab awake.
  const chosen = ids[1];
  await openMenuAt(`document.querySelector('[data-tab-id="${chosen}"]')`);
  await clickMenuItem('Sleep Other Tabs');
  const expectedSleeping = ids.filter(id => id !== chosen && id !== active);
  await until(async () => (await sleepingIds()).length === expectedSleeping.length, 'Sleep Other Tabs sleeps the other background tabs');
  sameIds(await sleepingIds(), expectedSleeping, 'Sleep Other Tabs sleeps every background tab except the chosen one');

  // Clicking a sleeping tab wakes it, and it stays awake.
  await evaluate(`document.querySelector('[data-tab-id="${ids[0]}"]').click();true`);
  await until(async () => await selectedId() === ids[0], 'Clicking a sleeping tab selects it');
  await delay(1200);
  assert.ok(!(await sleepingIds()).includes(ids[0]), 'Clicking wakes the tab');

  // Sleep Group sleeps the group members that are not active.
  // ids[1] is awake and not active, so it is a valid group member for this test.
  ids = await tabIds();
  await openMenuAt(`document.querySelector('[data-tab-id="${chosen}"]')`);
  await clickMenuItem('New Tab Group');
  const create = `[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Create')`;
  await until(async () => await evaluate<boolean>(`!!${create}`), 'The group name is asked');
  await evaluate(`${create}.click();true`);
  await until(async () => await evaluate<boolean>(`!!document.querySelector('[data-tab-group]')`), 'Group is created');
  const grouped = chosen;
  await evaluate(`document.querySelector('[data-tab-group]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:30}));true`);
  await until(async () => !!(await menuItem('Sleep Group')), 'Group menu offers Sleep Group');
  assert.ok((await menuItem('Sleep Group'))?.enabled, 'Sleep Group is enabled for a background group');
  await clickMenuItem('Sleep Group');
  await until(async () => (await sleepingIds()).includes(grouped), 'Sleep Group puts the group member to sleep');
  await delay(1200);
  assert.ok((await sleepingIds()).includes(grouped), 'Sleep Group stays asleep');

  // A short timer must not wake tabs that Sleep now put to sleep.
  await settings({ tabSleepValue: 1, tabSleepUnit: 'seconds' });
  await delay(2500);
  assert.ok((await sleepingIds()).includes(grouped), 'The timer does not wake a tab slept by Sleep Group');
  assert.ok(!(await sleepingIds()).includes(await selectedId()), 'The active tab stays awake under the timer');
  await command('screenshot', { file: path.join(root, 'sleep-now.png') });
  console.log(`PASS: Sleep Tab, Sleep Other Tabs and Sleep Group sleep the right tabs and wake on click. Artifacts: ${root}`);
} finally {
  try { await command('quit'); } catch { /* Fixture only. */ }
  if (child.exitCode === null) child.kill();
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
}
