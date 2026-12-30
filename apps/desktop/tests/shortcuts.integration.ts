// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

const server = createServer((_request, response) => {
  response.setHeader('Content-Type', 'text/html');
  response.end(`<title>Keys</title><script>window.keys = []; addEventListener('keydown', (event) => keys.push(event.key));</script>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const site = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
const mira = await startMira('shortcuts');
const { until, evaluate, inPage } = mira;
const mod = process.platform === 'darwin' ? 'meta' : 'control';
const label = process.platform === 'darwin' ? 'Cmd' : 'Ctrl';
const press = async (key: string, modifiers = [mod], index = 0) => {
  for (const type of ['keyDown', 'keyUp']) await mira.command('mouse-input', { index, input: { type, keyCode: key, modifiers } });
};
const pressInPage = async (key: string, modifiers = [mod]) => mira.command('page-key', {
  value: key, input: { modifiers },
  webContentsId: await evaluate(`[...document.querySelectorAll('webview')].find((view) => getComputedStyle(view).visibility === 'visible').getWebContentsId()`),
});
const tabs = () => evaluate<number>(`document.querySelectorAll('[data-tab-id]').length`);
const field = (id: string) => `document.querySelector('[data-shortcut="${id}"] input')`;
const shown = (id: string) => evaluate<string>(`${field(id)}.value`);
const choose = async (id: string, key: string, modifiers = [mod]) => {
  // Hidden windows have no focus, so they send no focus events either.
  await evaluate(`${field(id)}.focus(); ${field(id)}.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); true`);
  await until(async () => await shown(id) === 'Press the new keys', 'A new shortcut can be typed');
  await press(key, modifiers);
};
const saved = () => { try { return mira.profileFile('shortcuts.v1.json'); } catch { return {}; } };

try {
  await mira.open('mira://Settings');
  await mira.click('#shortcuts-open');
  await until(async () => await shown('new-tab') === `${label}+T`, 'The defaults are listed');
  const before = await tabs();

  await choose('new-tab', 'K');
  await until(async () => await shown('new-tab') === `${label}+K`, 'The new shortcut is shown');
  assert.deepEqual(saved(), { 'new-tab': 'Mod+K' });
  await choose('close-tab', 'C');
  await until(() => evaluate<boolean>(`document.querySelector('[data-shortcut="close-tab"]').innerText.includes('is reserved')`), 'Copy cannot be taken');
  await press('Escape', []);
  await until(async () => await shown('close-tab') === `${label}+W`, 'Escape keeps the shortcut');
  await choose('close-tab', 'J');
  await until(() => evaluate<boolean>(`document.querySelector('[data-shortcut="close-tab"]').innerText.includes('“Downloads”')`), 'A clash is pointed out');
  assert.equal(await shown('close-tab'), `${label}+W`, 'Nothing changes before it is confirmed');
  await evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent === 'Use it here instead').click(); true`);
  await until(async () => await shown('open-downloads') === 'None', 'The other action gives up the shortcut');
  assert.equal(await tabs(), before, 'Shortcuts do not run while a new one is typed');

  await mira.open(site);
  await pressInPage('K');
  await until(async () => await tabs() === before + 2, 'The new shortcut works in a page');
  await press('T');
  await press('K');
  await until(async () => await tabs() === before + 3, 'The new shortcut works in the window, and the old one does not');
  await press('J');
  await until(async () => await tabs() === before + 2, 'The taken shortcut closes the tab');
  await press('J');
  await until(async () => await tabs() === before + 1 && await inPage<boolean>('Array.isArray(window.keys)') === true, 'The page is back');
  await pressInPage('T');
  await until(async () => (await inPage<string[]>('window.keys'))?.includes('t') === true, 'The page receives the freed shortcut');
  assert.equal(await tabs(), before + 1);

  await mira.restart();
  const count = await tabs();
  await press('K');
  await until(async () => await tabs() === count + 1, 'Shortcuts survive a restart');
  await mira.invoke('shortcuts-set', [{}]);
  await press('T');
  await until(async () => await tabs() === count + 2, 'Defaults come back');
  console.log('PASS: custom shortcuts');
} finally {
  await mira.quit();
  server.close();
}
