// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { startMira } from './miraApp.ts';

const server = http.createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Draft</title><script>addEventListener('beforeunload', (event) => event.preventDefault());</script>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const mira = await startMira('close-questions');
const { until, evaluate } = mira;
const titles = () => evaluate<string[]>(`[...document.querySelectorAll('[data-tab-id]')].map((tab) => tab.textContent)`);
const active = () => evaluate<string | undefined>(`document.querySelector('.theme-tab-selected')?.textContent`);
const question = `[...document.querySelectorAll('.site-interaction')].find((item) => !item.closest('[inert]') && item.checkVisibility({ visibilityProperty: true }))`;
const asked = (text: string) => evaluate<boolean>(`!!${question}?.textContent.includes(${JSON.stringify(text)})`);
const answer = async (label: string) => {
  await evaluate(`[...${question}.querySelectorAll('button')].find((item) => item.textContent === ${JSON.stringify(label)}).click(); true`);
  await until(async () => !(await evaluate(`!!${question}`)), 'The question closes');
};
const closeTab = (title: string) => evaluate(`[...document.querySelectorAll('[data-tab-id]')].find((tab) => tab.textContent === ${JSON.stringify(title)}).querySelector('[aria-label="Close tab"]').click(); true`);
const select = (title: string) => evaluate(`[...document.querySelectorAll('[data-tab-id]')].find((tab) => tab.textContent === ${JSON.stringify(title)}).click(); true`);

try {
  await mira.open('mira://History');
  await mira.open(url);
  await mira.open('mira://Downloads');
  await mira.open('mira://Bookmarks');
  await until(async () => (await active()) === 'Bookmarks', 'The last tab is active');

  await closeTab('Draft');
  await until(() => asked('Leave site?'), 'A background tab shows its question');
  assert.equal(await active(), 'Draft');
  await answer('Stay');
  assert.ok((await titles()).includes('Draft'), 'The tab stays open');

  await select('Bookmarks');
  await until(async () => (await active()) === 'Bookmarks', 'Another tab is active');
  await closeTab('Draft');
  await until(() => asked('Leave site?'), 'The tab asks again');
  await answer('Leave');
  await until(async () => !(await titles()).includes('Draft'), 'The tab closes');
  assert.equal(await active(), 'Bookmarks', 'Mira returns to the tab that was open');

  // Closing the window shows the question too, including one from a text file.
  const file = path.join(mira.root, 'notes.txt');
  fs.writeFileSync(file, 'saved');
  await mira.open(pathToFileURL(file).href);
  await until(async () => (await titles()).includes('notes.txt'), 'The file opens');
  const id = await evaluate<string>(`document.querySelector('.theme-tab-selected').dataset.tabId`);
  await until(async () => {
    await evaluate(`window.electron.ipcRenderer.send('editor-change', ${JSON.stringify(id)}, 'changed'); true`);
    return await evaluate<boolean>(`!!document.querySelector('.theme-tab-selected [aria-label="Unsaved changes"]')`);
  }, 'The file changes');
  await select('Bookmarks');
  await until(async () => (await active()) === 'Bookmarks', 'Another tab is active again');
  await evaluate(`void window.electron.ipcRenderer.invoke('window-close'); true`);
  await until(() => asked('Save changes'), 'Closing the window shows the file and its question');
  assert.equal(await active(), 'notes.txt');
  await evaluate(`[...${question}.querySelectorAll('button')].find((item) => item.textContent === 'Don’t Save').click(); true`);
  await until(async () => (await mira.windowCount()) === 0, 'The window closes');
  console.log('PASS: questions about closing are visible');
} finally {
  await mira.quit();
  server.close();
}
