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
const root = fs.mkdtempSync(path.join(temporaryRoot, 'undo-close-ui-'));
const data = path.join(root, 'data');
const fixture = path.join(root, 'app');
fs.mkdirSync(data);
fs.mkdirSync(fixture);
fs.writeFileSync(path.join(data, 'app-state.json'), JSON.stringify({ onboardingCompleted: true }));
fs.writeFileSync(
  path.join(fixture, 'package.json'),
  JSON.stringify({
    name: 'mira-undo-close-test',
    type: 'module',
    main: fileURLToPath(new URL('profileWorker.electron.ts', import.meta.url)),
  }),
);
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<title>Undo fixture</title><h1>Undo close</h1>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
assert.ok(address && typeof address !== 'string');
const url = `http://127.0.0.1:${address.port}/`;
const environment: NodeJS.ProcessEnv = {
  ...process.env,
  MIRA_TEST_USER_DATA_DIR: data,
  MIRA_PROFILE_TEST_CONTROL: root,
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
const invoke = (channel: string, ...args: unknown[]) =>
  evaluate(`window.electron.ipcRenderer.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)})`);
const tabCount = () => evaluate<number>(`document.querySelectorAll('.theme-tab[data-tab-id]').length`);
const notice = () => evaluate<string | null>(`document.querySelector('[role="status"]')?.textContent ?? null`);
const hasUndoLink = (text: string) => evaluate<boolean>(
  `Array.from(document.querySelectorAll('[role="status"] button')).some(button=>button.textContent.trim()==='Undo')&&document.querySelector('[role="status"]').textContent.includes(${JSON.stringify(text)})`,
);

try {
  await until(() => fs.existsSync(path.join(root, 'default-ready.json')), 'Electron ready');
  await until(async () => { try { return await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`); } catch { return false; } }, 'Renderer ready');

  // Closing a blank new tab records nothing, so no notice appears. The page tab keeps the window open.
  await invoke('tab-open-url-in-new-tab', url);
  await command('shortcut', { value: 'new-tab' });
  await until(async () => await evaluate<boolean>(`document.querySelector('.theme-tab-selected')?.dataset.tabId !== undefined`), 'Blank tab selected');
  await command('shortcut', { value: 'close-tab' });
  await delay(300);
  await until(async () => await evaluate<boolean>(`!document.querySelector('[role="status"]')`), 'Blank tab close shows no notice');
  await invoke('tab-open-url-in-new-tab', url);
  const before = await tabCount();
  await command('shortcut', { value: 'close-tab' });
  await until(() => hasUndoLink('Tab closed'), 'Closing a recorded tab shows Tab closed with Undo');
  assert.equal(await tabCount(), before - 1, 'The tab closes');

  // Hovering pauses the timer, so the notice survives past five seconds.
  await evaluate(`document.querySelector('[role="status"]').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));true`);
  await delay(5600);
  assert.ok(await notice(), 'Notice stays while pointed at');
  await evaluate(`document.querySelector('[role="status"]').dispatchEvent(new PointerEvent('pointerout',{bubbles:true,relatedTarget:document.body}));true`);
  await until(async () => (await notice()) === null, 'Notice hides after the timer resumes', 7_000);

  // Undo restores the tab through its own entry id.
  await invoke('tab-open-url-in-new-tab', url);
  await until(async () => await evaluate<boolean>(`!!document.querySelector('.theme-tab-selected')`), 'Second page tab selected');
  const beforeUndo = await tabCount();
  await command('shortcut', { value: 'close-tab' });
  await until(() => hasUndoLink('Tab closed'), 'Notice shown before Undo');
  await evaluate(`Array.from(document.querySelectorAll('[role="status"] button')).find(button=>button.textContent.trim()==='Undo').click();true`);
  await until(async () => await tabCount() === beforeUndo, 'Undo restores the closed tab');
  await until(async () => (await notice()) === null, 'Undo hides the notice');

  // Reopening another way (the reopen shortcut) hides the notice.
  await command('shortcut', { value: 'close-tab' });
  await until(() => hasUndoLink('Tab closed'), 'Notice shown before reopen');
  await command('shortcut', { value: 'reopen-closed-tab' });
  await until(async () => (await notice()) === null, 'Reopening the tab hides the notice');
  console.log('undoClose integration checks passed');
} finally {
  child.kill();
  server.close();
}
