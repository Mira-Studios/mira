// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const temporaryRoot = path.resolve(desktop, '../../.tmp');
fs.mkdirSync(temporaryRoot, { recursive: true });
const root = fs.mkdtempSync(path.join(temporaryRoot, 'quick-answers-ui-'));
const data = path.join(root, 'data');
const fixture = path.join(root, 'app');
fs.mkdirSync(data);
fs.mkdirSync(fixture);
fs.writeFileSync(path.join(data, 'app-state.json'), JSON.stringify({ onboardingCompleted: true }));
fs.writeFileSync(
  path.join(fixture, 'package.json'),
  JSON.stringify({
    name: 'mira-quick-answers-test',
    type: 'module',
    main: fileURLToPath(new URL('profileWorker.electron.ts', import.meta.url)),
  }),
);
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
const count = async () => (await command<{ windows: number[] }>('snapshot')).windows.length;

// Types through React's input handler, as a user would.
const type = (value: string) =>
  evaluate(`(() => {
    const input = document.querySelector('input[role="combobox"]');
    input.focus();input.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
const key = (name: string) =>
  evaluate(`document.querySelector('input[role="combobox"]').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true })), true`);
const rows = () =>
  evaluate<Array<{ title: string; action: string; selected: boolean }>>(`[...document.querySelectorAll('.address-suggestion')].map(row => ({
    title: row.querySelector('.address-suggestion-title')?.textContent ?? '',
    action: row.querySelector('.address-suggestion-action')?.textContent ?? '',
    selected: row.classList.contains('address-suggestion-selected'),
  }))`);
const inputValue = () => evaluate<string>(`document.querySelector('input[role="combobox"]').value`);
const copied = () => evaluate<string[]>(`window.__copied`);
const spyOnClipboard = () =>
  evaluate(`window.__copied = []; navigator.clipboard.writeText = async text => { window.__copied.push(text); }; true`);

try {
  await until(() => fs.existsSync(path.join(root, 'default-ready.json')), 'Electron ready');
  await until(async () => (await count()) > 0, 'Browser opens');
  await until(
    async () => await evaluate<boolean>(`!!document.querySelector('input[role="combobox"]')`),
    'Address bar ready',
  );
  await spyOnClipboard();

  await type('12*8');
  await until(async () => (await rows())[0]?.title === '96', 'Answer row is the first row');
  let current = await rows();
  assert.deepEqual(current[0], { title: '96', action: 'Copy', selected: false }, 'Answer row is not selected');
  assert.equal(current.at(-1)?.title, 'Search 12*8', 'Search row keeps its place at the end');
  assert.equal(current.filter(row => row.selected).length, 0, 'No row is the default choice');

  await key('ArrowDown');
  current = await rows();
  assert.equal(current[0].selected, true, 'Arrow down selects the answer row');
  await key('Enter');
  await until(async () => (await copied()).length === 1, 'Enter on the selected answer copies it');
  assert.deepEqual(await copied(), ['96']);
  assert.equal(await inputValue(), '96', 'Address text shows the answer');

  await type('5 km in miles');
  await until(async () => (await rows())[0]?.title === '3.106855961 mi', 'Conversion row shows');
  await evaluate(`document.querySelector('.address-suggestion').click(), true`);
  await until(async () => (await copied()).length === 2, 'Clicking the answer copies it');
  assert.equal((await copied())[1], '3.106855961 mi');
  assert.equal(await inputValue(), '3.106855961 mi', 'Clicking shows the answer in the address text');

  await type('192.168.1.1');
  await until(async () => (await rows()).every(row => row.action !== 'Copy'), 'No answer row for an IP address');
  await key('Tab');
  assert.equal(await inputValue(), '192.168.1.1', 'Tab completes the first existing row, not an answer');

  // Enter without arrows still searches for the text. Last, because the search replaces what is typed.
  await type('12*8');
  await until(async () => (await rows())[0]?.title === '96', 'Answer row shows again');
  await key('Enter');
  await delay(200);
  assert.equal((await copied()).length, 2, 'Enter does not copy the answer');
} finally {
  child.kill();
}
