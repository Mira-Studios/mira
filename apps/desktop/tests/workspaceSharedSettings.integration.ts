// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

const mira = await startMira('workspace-shared-settings');
const { until, evaluate, invoke } = mira;
const saved = (key: string) => evaluate(`JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}').${key}`);
const checked = (id: string) => evaluate<boolean | undefined>(`document.querySelector('#${id}')?.checked`, 1);

try {
  await mira.saveSettings({ adBlockEnabled: false, animationsEnabled: true });
  const { id } = await invoke<{ id: string }>('workspaces-save', [{ name: 'Work' }]);
  await invoke('workspaces-open', [id]);
  await mira.windowReady(1);

  await invoke('tab-open-url-in-new-tab', ['mira://Settings#section=general'], 1);
  await until(async () => await checked('ad-block-enabled') === false, 'Settings open in the workspace');
  await evaluate(`document.querySelector('#ad-block-enabled').click(); true`, 1);
  await until(async () => await saved('adBlockEnabled') === true, 'A setting of the whole profile is saved');
  await delay(500);
  assert.equal(await saved('adBlockEnabled'), true, 'It is not undone');
  console.log('PASS: workspace windows save shared settings');

  await invoke('tab-open-url-in-new-tab', ['mira://Settings#section=appearance'], 1);
  await until(async () => await checked('animations-enabled') === true, 'Appearance opens');
  await evaluate(`document.querySelector('#animations-enabled').click(); true`, 1);
  await until(async () => await evaluate(`JSON.parse(localStorage.getItem('mira.workspace.settings.v1.${id}')).animationsEnabled`) === false, 'A workspace setting is saved');
  assert.equal(await saved('animationsEnabled'), true, 'It stays in the workspace');
  console.log('PASS: workspace settings stay in the workspace');
} finally {
  await mira.quit();
}
