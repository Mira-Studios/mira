// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { startMira } from './miraApp.ts';

const mira = await startMira('page-errors');
const { until, evaluate } = mira;
const text = () => evaluate<string>(`document.body.innerText`);
const breakFolders = (broken: boolean) => evaluate(`(() => {
  const repeat = window.originalRepeat ??= String.prototype.repeat;
  // Only used by the Bookmarks page, to indent the folder list.
  String.prototype.repeat = function (count) {
    if (${broken} && String(this) === '\\u3000') throw new Error('Test error');
    return repeat.call(this, count);
  };
  return true;
})()`);

try {
  await evaluate(`localStorage.setItem('mira.bookmarks.v1', JSON.stringify([{ id: 'work', title: 'Work', type: 'folder', createdAt: 1, updatedAt: 1, children: [] }])); true`);
  await mira.restart();
  await mira.open('mira://History');
  await breakFolders(true);
  await mira.open('mira://Bookmarks');
  await until(async () => (await text()).includes('Tab Crashed'), 'A page that fails shows the crash page');
  assert.equal(await evaluate(`document.querySelectorAll('[data-tab-id]').length`), 2, 'The tabs stay');

  await breakFolders(false);
  await evaluate(`[...document.querySelectorAll('button')].find((item) => /reload/i.test(item.textContent)).click(); true`);
  await until(async () => await evaluate(`!!document.querySelector('.drag-handle')`), 'Reloading brings the page back');

  await mira.open('mira://Settings');
  await until(async () => await evaluate(`!!document.querySelector('.settings-sidebar')`), 'Settings opens');
  await evaluate(`document.querySelector('.settings-sidebar').dataset.kept = 'yes'; true`);
  await evaluate(`(() => {
    const field = document.querySelector('.address-input');
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'mira://Settings#section=search');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await evaluate(`document.querySelector('.address-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); true`);
  await until(async () => (await evaluate<string>(`document.querySelector('.address-input').value`)).endsWith('#section=search')
    && await evaluate(`document.activeElement?.className !== 'address-input'`), 'The address changes');
  assert.equal(await evaluate(`document.querySelectorAll('[data-kept]').length`), 1, 'Another section does not rebuild the page');
  console.log('PASS: an error in one page leaves the window alone');
} finally {
  await mira.quit();
}
