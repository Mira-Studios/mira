// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

const mira = await startMira('settings-tabs');
const { until, evaluate, invoke } = mira;
/** The switch with this ID in every open Settings tab. */
const switches = (id: string) => evaluate<boolean[]>(`[...document.querySelectorAll('#${id}')].map((item) => item.checked)`);
const toggle = (id: string, tab: number) => evaluate(`document.querySelectorAll('#${id}')[${tab}].click(); true`);
const saved = (key: string) => evaluate(`JSON.parse(localStorage.getItem('mira.settings.browser.v1') || '{}').${key}`);

try {
  for (const count of [1, 2]) {
    // Mira ignores the same address opened twice in quick succession.
    if (count > 1) await delay(600);
    await invoke('tab-open-url-in-new-tab', ['mira://Settings#section=appearance']);
    await until(async () => (await switches('animations-enabled')).length === count, `Settings tab ${count} opens`);
  }
  const [dark] = await switches('raw-file-dark-mode-enabled');
  const [animations] = await switches('animations-enabled');

  await toggle('raw-file-dark-mode-enabled', 0);
  await until(async () => await saved('rawFileDarkModeEnabled') === !dark, 'The first tab saves its change');
  await until(async () => (await switches('raw-file-dark-mode-enabled')).every((on) => on === !dark), 'The second tab shows it');
  await toggle('animations-enabled', 1);
  await until(async () => await saved('animationsEnabled') === !animations, 'The second tab saves its change');
  assert.equal(await saved('rawFileDarkModeEnabled'), !dark, 'The first tab keeps its change');
  await until(async () => (await switches('animations-enabled')).every((on) => on === !animations), 'The first tab shows it');

  // Changes made in both tabs at once are both kept.
  await evaluate(`document.querySelectorAll('#raw-file-dark-mode-enabled')[0].click(); document.querySelectorAll('#animations-enabled')[1].click(); true`);
  await until(async () => await saved('rawFileDarkModeEnabled') === dark && await saved('animationsEnabled') === animations, 'Both changes are saved');
  await delay(700);
  assert.deepEqual([await switches('raw-file-dark-mode-enabled'), await switches('animations-enabled')],
    [[dark, dark], [animations, animations]], 'The tabs settle on the same values');
  console.log('PASS: settings tabs keep each other up to date');
} finally {
  await mira.quit();
}
