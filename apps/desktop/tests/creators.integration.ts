// Build the renderer before running this isolated Electron flow test.
import { startMira } from './miraApp.ts';

const mira = await startMira('creators');
const { until, evaluate } = mira;
const setValue = (selector: string, value: string) => evaluate(`(() => {
  const input = ${selector};
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
const variable = (name: string) => evaluate<string>(`document.documentElement.style.getPropertyValue(${JSON.stringify(name)}).trim()`);
const closeTab = () => evaluate(`[...document.querySelectorAll('[aria-label="Close tab"]')].at(-1).click(); true`);

try {
  await mira.open('mira://History');
  for (const { page, name, typed, input } of [
    {
      page: 'LayoutCreator', name: '--layoutControlRadius', typed: ['1', '11', '11p', '11px'],
      input: `[...document.querySelectorAll('.creator-value-row')].find((row) => row.textContent.includes('layoutControlRadius')).querySelector('input')`,
    },
    {
      page: 'ThemeCreator', name: '--bg', typed: ['#12345', '#123456'],
      input: `[...document.querySelectorAll('.theme-creator-value-row')].find((row) => row.querySelector('.settings-setting-label').textContent === 'App Background').querySelector('.creator-code-input')`,
    },
  ]) {
    const saved = await variable(name);
    await mira.open(`mira://${page}`);
    await until(async () => await evaluate(`!!document.querySelector('.creator-page')`), `${page} opens`);
    // Each key press is a change of its own.
    for (const value of typed) await setValue(input, value);
    await until(async () => (await variable(name)) === typed.at(-1), `${page} previews what is typed`);
    await closeTab();
    await until(async () => (await variable(name)) === saved, `Closing ${page} restores the saved look`);
  }
  console.log('PASS: creator pages preview changes without keeping them');
} finally {
  await mira.quit();
}
