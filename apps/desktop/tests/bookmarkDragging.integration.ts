// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

const mira = await startMira('bookmark-dragging');
const { until, evaluate } = mira;
type Item = { id: string; title: string; children?: Item[] };
const bookmark = (title: string, parentId?: string) => ({ id: title, title, type: 'bookmark', url: `https://${title}.example/`, createdAt: 1, updatedAt: 1, parentId });
const folder = (title: string, children: unknown[]) => ({ id: title, title, type: 'folder', createdAt: 1, updatedAt: 1, children });
const saved = async () => {
  const items = await evaluate<Item[]>(`JSON.parse(localStorage.getItem('mira.bookmarks.v1'))`);
  return items.map((item) => item.children ? `${item.title}(${item.children.map((child) => child.title).join()})` : item.title).join(' ');
};
const row = (title: string) => `[...document.querySelectorAll('.drag-handle')].map((handle) => handle.parentElement).find((item) => item.querySelector('[title=${JSON.stringify(title)}]'))`;
const center = (title: string) => evaluate<{ x: number; y: number }>(`(() => { const rect = ${row(title)}.querySelector('.drag-handle').getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; })()`);
const mouse = (type: string, { x, y }: { x: number; y: number }, target = 'window') => evaluate(`${target}.dispatchEvent(new MouseEvent(${JSON.stringify(type)}, { clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true })); true`);
const moveTo = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
  for (let step = 1; step <= 6; step++) {
    await mouse('mousemove', { x: from.x + (to.x - from.x) * step / 6, y: from.y + (to.y - from.y) * step / 6 });
    await delay(60); // Mira swaps bookmarks at most every 50 ms.
  }
};
const drag = async (title: string, to: { x: number; y: number }, release = 'mouseup') => {
  const from = await center(title);
  await mouse('mousedown', from, `${row(title)}.querySelector('.drag-handle')`);
  await moveTo(from, to);
  await mouse(release, to);
  await delay(100);
};

try {
  await evaluate(`localStorage.setItem('mira.bookmarks.v1', ${JSON.stringify(JSON.stringify([
    folder('Work', [bookmark('one', 'Work'), bookmark('two', 'Work'), bookmark('three', 'Work')]), folder('Home', [bookmark('garden', 'Home')]), bookmark('news'),
  ]))}); true`);
  await mira.restart();
  await mira.open('mira://Bookmarks');
  await until(async () => await evaluate(`!!${row('Work')}`), 'The bookmarks are shown');
  await evaluate(`${row('Work')}.click(); true`);
  await until(async () => await evaluate(`!!${row('three')}`), 'The folder opens');

  const third = await center('three');
  await drag('one', { x: third.x, y: third.y + 4 });
  assert.equal(await saved(), 'Work(two,three,one) Home(garden) news', 'A bookmark can be reordered inside its folder');

  const first = await center('two');
  await drag('one', { x: first.x, y: first.y - 4 }, 'blur');
  assert.match(await saved(), /^Work\(.*one.*\) Home/, 'Losing focus does not move a bookmark out of its folder');

  const outside = await center('news');
  await drag('one', { x: outside.x, y: outside.y });
  assert.match(await saved(), /^Work\((two,three|three,two)\) Home\(garden\) news one$/, 'Dragging out of the folder still works');

  // Close Work, so that the two folders are next to each other, and hover over both.
  await evaluate(`${row('Work')}.click(); true`);
  await until(async () => !(await evaluate(`!!${row('two')}`)), 'The folder closes');
  const from = await center('news');
  await mouse('mousedown', from, `${row('news')}.querySelector('.drag-handle')`);
  await moveTo(from, await center('Work'));
  await mouse('mousemove', await center('Home'));
  await until(async () => await evaluate(`!!${row('garden')}`), 'The folder under the pointer opens');
  assert.equal(await evaluate(`!!${row('two')}`), false, 'The folder that was only passed stays closed');
  await mouse('mouseup', await center('Home'));
  await until(async () => /Home\(garden,news\)/.test(await saved()), 'The bookmark is dropped into the folder');
  console.log('PASS: bookmarks can be dragged on their page');
} finally {
  await mira.quit();
}
