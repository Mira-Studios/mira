// Starts an isolated, windowless copy of Mira for integration suites. Build the renderer first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const desktop = fileURLToPath(new URL('../', import.meta.url));

export async function startMira(name: string, env: NodeJS.ProcessEnv = {}) {
  const temporaryRoot = path.resolve(desktop, '../../.tmp');
  fs.mkdirSync(temporaryRoot, { recursive: true });
  const root = fs.mkdtempSync(path.join(temporaryRoot, `${name}-`));
  const data = path.join(root, 'data');
  const fixture = path.join(root, 'app');
  fs.mkdirSync(data);
  fs.mkdirSync(fixture);
  fs.writeFileSync(path.join(data, 'app-state.json'), JSON.stringify({ onboardingCompleted: true }));
  fs.writeFileSync(path.join(fixture, 'package.json'), JSON.stringify({
    name: `mira-${name}-test`, type: 'module',
    main: fileURLToPath(new URL('profileWorker.electron.ts', import.meta.url)),
  }));
  const environment: NodeJS.ProcessEnv = {
    ...process.env, MIRA_TEST_USER_DATA_DIR: data, MIRA_PROFILE_TEST_CONTROL: root, ...env,
  };
  delete environment.ELECTRON_RUN_AS_NODE;
  let child: ChildProcess;
  let output = '';

  async function until(check: () => boolean | Promise<boolean>, message: string, timeout = 15_000) {
    const deadline = Date.now() + timeout;
    while (!(await check())) {
      assert.ok(Date.now() < deadline, `${message}\n${output.slice(-2000)}`);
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
  const invoke = <T = unknown>(channel: string, args: unknown[] = [], index = 0) => evaluate<T>(
    `window.electron.ipcRenderer.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)})`, index,
  );
  /** Runs code in the visible page, or returns null while it is still attaching. */
  const inPage = <T = unknown>(code: string, index = 0) => evaluate<T | null>(`(() => {
    const view = [...document.querySelectorAll('webview')].find(item => getComputedStyle(item).visibility === 'visible');
    if (!view) return null;
    try {
      return Promise.race([
        view.executeJavaScript(${JSON.stringify(code)}).catch(() => null),
        new Promise(resolve => setTimeout(() => resolve(null), 1000)),
      ]);
    } catch { return null; }
  })()`, index);
  const windowCount = async () => (await command<{ windows: number[] }>('snapshot')).windows.length;
  const windowReady = async (index = 0) => {
    await until(async () => (await windowCount()) > index, 'Window opens');
    await until(async () => await evaluate<boolean>(`!!document.querySelector('[data-tab-id]')`, index), 'Window is ready');
  };
  async function launch() {
    fs.rmSync(path.join(root, 'default-ready.json'), { force: true });
    child = spawn(createRequire(import.meta.url)('electron') as string, [fixture],
      { cwd: desktop, env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', (value) => { output += String(value); });
    await until(() => fs.existsSync(path.join(root, 'default-ready.json')), 'Mira starts');
    await windowReady();
  }
  const running = () => child.exitCode === null && child.signalCode === null;
  async function quit() {
    if (!running()) return;
    await command('quit').catch(() => undefined);
    // Mira treats a polite signal as a request to quit, which it may just have ignored.
    await until(() => !running(), 'Mira quits').catch(() => child.kill('SIGKILL'));
  }
  await launch();
  return {
    root, data, until, command, evaluate, invoke, inPage, windowCount, windowReady, launch, quit, running,
    /** Reads a file of the default profile. */
    profileFile: (file: string) => JSON.parse(fs.readFileSync(path.join(data, 'Profiles/default', file), 'utf8')),
    click: (selector: string, index = 0) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`, index),
    saveSettings: (values: Record<string, unknown>, index = 0) => evaluate(`localStorage.setItem('mira.settings.browser.v1', JSON.stringify({
      ...JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}'), ...${JSON.stringify(values)} }));
      window.dispatchEvent(new Event('mira:settings-changed')); true`, index),
    /** Opens an address in a new tab and waits for it to load. */
    async open(url: string, index = 0) {
      // Test servers have no certificate, so keep Mira from upgrading their links to HTTPS.
      if (url.startsWith('http:')) await evaluate(`localStorage.setItem('mira.unsecure-site.allowed.${new URL(url).host}', '1'); true`, index);
      await invoke('tab-open-url-in-new-tab', [url], index);
      if (/^https?:/.test(url)) await until(async () => await inPage(`document.readyState === 'complete' && location.href`, index) === new URL(url).href, `${url} opens`);
    },
    async restart() { await quit(); await launch(); },
  };
}
